import { HTTPException } from "hono/http-exception";
import { logger } from "../../../lib/logger";
import type {
	CanonicalEvent,
	ConnectorNormalizer,
	ConnectorNormalizerResult,
} from "../../types";
import type {
	PoolInfo,
	SolDefiDex,
	SolDefiEventType,
	TokenMeta,
} from "./types";

// ---------------------------------------------------------------------------
// Common
// ---------------------------------------------------------------------------

/**
 * Common routing intermediates on Solana.
 * DEXes frequently route multi-hop trades through these tokens.
 */
const COMMON_INTERMEDIATES = [
	"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
	"Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
	"So11111111111111111111111111111111111111112", // SOL
];

/** Unified result from pool discovery across any DEX */
interface PoolDiscoveryResult {
	pools: PoolInfo[];
	tokenMetas: Map<string, TokenMeta>;
	directCount: number;
	routingCount: number;
}

// ---------------------------------------------------------------------------
// Orca Whirlpool pool discovery API
// ---------------------------------------------------------------------------

interface OrcaPoolToken {
	mint: string;
	symbol: string;
	name: string;
	decimals: number;
}

interface OrcaPool {
	address: string;
	tokenA: OrcaPoolToken;
	tokenB: OrcaPoolToken;
	tokenMintA: string;
	tokenMintB: string;
	tokenVaultA: string;
	tokenVaultB: string;
	tvlUsdc?: number;
}

/**
 * Fetch Orca Whirlpool pools for a token pair.
 * Returns pools sorted by TVL (highest first) — up to `limit` results.
 * Returns empty array on API error or no pools (does not throw).
 */
async function fetchOrcaPools(
	mintA: string,
	mintB: string,
	limit = 5,
): Promise<OrcaPool[]> {
	const url = `https://api.orca.so/v2/solana/pools?tokensBothOf=${mintA},${mintB}&sortBy=tvl&sortDirection=desc&size=${limit}`;

	try {
		const res = await fetch(url);
		if (!res.ok) return [];
		const json = (await res.json()) as { data?: OrcaPool[] };
		return json.data ?? [];
	} catch {
		return [];
	}
}

/**
 * Map an Orca pool to our internal PoolInfo, normalizing base/quote orientation.
 */
function orcaToPoolInfo(pool: OrcaPool, baseMint: string): PoolInfo {
	const isBaseA = pool.tokenMintA === baseMint;
	return {
		address: pool.address,
		dex: "orca_whirlpool",
		baseVault: isBaseA ? pool.tokenVaultA : pool.tokenVaultB,
		quoteVault: isBaseA ? pool.tokenVaultB : pool.tokenVaultA,
	};
}

/**
 * Extract token metadata from an Orca pool response.
 */
function orcaExtractTokenMeta(pool: OrcaPool, mint: string): TokenMeta {
	const isA = pool.tokenMintA === mint;
	const token = isA ? pool.tokenA : pool.tokenB;
	return {
		mint,
		decimals: token.decimals,
		symbol: token.symbol || mint.slice(0, 6),
		name: token.name || token.symbol || mint.slice(0, 6),
	};
}

/**
 * Discover Orca Whirlpool pools for a token pair.
 *
 * When `includeRouting` is true, also fetches pools that use common
 * intermediates (USDC/USDT/SOL) so multi-hop Jupiter routes can still
 * be classified as swaps on the requested pair. When false, only direct
 * pools are returned — use this for liquidity-only filters since LP
 * adds/removes always happen on the direct pool, and routing pools
 * only introduce false positives from aggregator-routed swaps.
 */
async function discoverOrcaPoolsForPair(
	baseToken: string,
	quoteToken: string,
	includeRouting: boolean,
): Promise<PoolDiscoveryResult> {
	// Direct pools
	const directPromise = fetchOrcaPools(baseToken, quoteToken, 3);

	// Routing intermediate pools (only when swaps are in scope)
	const routingPromises: Promise<OrcaPool[]>[] = [];
	if (includeRouting) {
		const intermediates = COMMON_INTERMEDIATES.filter(
			(mint) => mint !== baseToken && mint !== quoteToken,
		);
		for (const intermediate of intermediates) {
			routingPromises.push(fetchOrcaPools(baseToken, intermediate, 1));
			routingPromises.push(fetchOrcaPools(intermediate, quoteToken, 1));
		}
	}

	const [directPools, ...routingResults] = await Promise.all([
		directPromise,
		...routingPromises,
	]);
	const routingPools = routingResults.flat();

	// Deduplicate and convert
	const seen = new Set<string>();
	const pools: PoolInfo[] = [];
	const tokenMetas = new Map<string, TokenMeta>();

	for (const pool of [...directPools, ...routingPools]) {
		if (seen.has(pool.address)) continue;
		seen.add(pool.address);

		pools.push(orcaToPoolInfo(pool, baseToken));

		// Collect token metadata from both sides of the pool
		if (!tokenMetas.has(pool.tokenMintA)) {
			tokenMetas.set(
				pool.tokenMintA,
				orcaExtractTokenMeta(pool, pool.tokenMintA),
			);
		}
		if (!tokenMetas.has(pool.tokenMintB)) {
			tokenMetas.set(
				pool.tokenMintB,
				orcaExtractTokenMeta(pool, pool.tokenMintB),
			);
		}
	}

	const directCount = new Set(directPools.map((p) => p.address)).size;

	return {
		pools,
		tokenMetas,
		directCount,
		routingCount: pools.length - directCount,
	};
}

// ---------------------------------------------------------------------------
// Raydium pool discovery API (AMM v4 + CLMM)
// ---------------------------------------------------------------------------

interface RaydiumMintInfo {
	address: string;
	symbol: string;
	name: string;
	decimals: number;
}

interface RaydiumPoolListItem {
	id: string;
	type: string;
	programId: string;
	mintA: RaydiumMintInfo;
	mintB: RaydiumMintInfo;
	tvl: number;
}

interface RaydiumPoolDetail {
	id: string;
	programId: string;
	mintA: { address: string };
	mintB: { address: string };
	vault: { A: string; B: string };
}

const RAYDIUM_PROGRAM_TO_DEX: Record<string, SolDefiDex> = {
	"675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": "raydium_amm",
	CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: "raydium_clmm",
};

/**
 * Fetch Raydium pools for a token pair via the Raydium V3 API.
 * Two-step process: discover pools by mints, then fetch vault addresses by pool IDs.
 * Returns empty result on API error or no pools (does not throw).
 */
async function fetchRaydiumPools(
	mintA: string,
	mintB: string,
	limit = 3,
): Promise<{ pools: PoolInfo[]; tokenMetas: Map<string, TokenMeta> }> {
	const empty = {
		pools: [] as PoolInfo[],
		tokenMetas: new Map<string, TokenMeta>(),
	};

	try {
		// Step 1: Find pools for the token pair (sorted by liquidity desc)
		const infoUrl = `https://api-v3.raydium.io/pools/info/mint?mint1=${mintA}&mint2=${mintB}&poolType=all&poolSortField=liquidity&sortType=desc&pageSize=${limit}&page=1`;
		const infoRes = await fetch(infoUrl);
		if (!infoRes.ok) return empty;

		const infoJson = (await infoRes.json()) as {
			success?: boolean;
			data?: { data?: RaydiumPoolListItem[] };
		};

		const poolList = infoJson.data?.data;
		if (!poolList?.length) return empty;

		// Step 2: Fetch vault addresses for discovered pools
		const poolIds = poolList.map((p) => p.id);
		const keysUrl = `https://api-v3.raydium.io/pools/key/ids?ids=${poolIds.join(",")}`;
		const keysRes = await fetch(keysUrl);
		if (!keysRes.ok) return empty;

		const keysJson = (await keysRes.json()) as {
			success?: boolean;
			data?: RaydiumPoolDetail[];
		};

		const poolDetails = keysJson.data;
		if (!poolDetails?.length) return empty;

		// Build vault lookup: pool ID → { A, B }
		const vaultLookup = new Map<string, { A: string; B: string }>();
		for (const detail of poolDetails) {
			if (detail.vault?.A && detail.vault?.B) {
				vaultLookup.set(detail.id, detail.vault);
			}
		}

		const pools: PoolInfo[] = [];
		const tokenMetas = new Map<string, TokenMeta>();

		for (const item of poolList) {
			const vault = vaultLookup.get(item.id);
			if (!vault) continue;

			const dex = RAYDIUM_PROGRAM_TO_DEX[item.programId];
			if (!dex) continue;

			// Orient base/quote to match the agent's requested pair
			const isBaseA = item.mintA.address === mintA;
			pools.push({
				address: item.id,
				dex,
				baseVault: isBaseA ? vault.A : vault.B,
				quoteVault: isBaseA ? vault.B : vault.A,
			});

			// Collect token metadata
			for (const mint of [item.mintA, item.mintB]) {
				if (!tokenMetas.has(mint.address)) {
					tokenMetas.set(mint.address, {
						mint: mint.address,
						decimals: mint.decimals,
						symbol: mint.symbol || mint.address.slice(0, 6),
						name: mint.name || mint.symbol || mint.address.slice(0, 6),
					});
				}
			}
		}

		return { pools, tokenMetas };
	} catch {
		return empty;
	}
}

/**
 * Discover Raydium pools for a token pair.
 *
 * See {@link discoverOrcaPoolsForPair} for the meaning of `includeRouting`.
 */
async function discoverRaydiumPoolsForPair(
	baseToken: string,
	quoteToken: string,
	includeRouting: boolean,
): Promise<PoolDiscoveryResult> {
	// Direct pools
	const directPromise = fetchRaydiumPools(baseToken, quoteToken, 3);

	// Routing intermediate pools (only when swaps are in scope)
	const routingPromises: Promise<{
		pools: PoolInfo[];
		tokenMetas: Map<string, TokenMeta>;
	}>[] = [];
	if (includeRouting) {
		const intermediates = COMMON_INTERMEDIATES.filter(
			(mint) => mint !== baseToken && mint !== quoteToken,
		);
		for (const intermediate of intermediates) {
			routingPromises.push(fetchRaydiumPools(baseToken, intermediate, 1));
			routingPromises.push(fetchRaydiumPools(intermediate, quoteToken, 1));
		}
	}

	const [directResult, ...routingResults] = await Promise.all([
		directPromise,
		...routingPromises,
	]);

	// Deduplicate and merge
	const seen = new Set<string>();
	const pools: PoolInfo[] = [];
	const tokenMetas = new Map<string, TokenMeta>();

	const addResult = (result: {
		pools: PoolInfo[];
		tokenMetas: Map<string, TokenMeta>;
	}) => {
		for (const pool of result.pools) {
			if (seen.has(pool.address)) continue;
			seen.add(pool.address);
			pools.push(pool);
		}
		for (const [mint, meta] of result.tokenMetas) {
			if (!tokenMetas.has(mint)) {
				tokenMetas.set(mint, meta);
			}
		}
	};

	addResult(directResult);
	for (const r of routingResults) {
		addResult(r);
	}

	const directCount = new Set(directResult.pools.map((p) => p.address)).size;

	return {
		pools,
		tokenMetas,
		directCount,
		routingCount: pools.length - directCount,
	};
}

// ---------------------------------------------------------------------------
// Combined discovery across all supported DEXes
// ---------------------------------------------------------------------------

/**
 * Discover pools across Orca Whirlpool and Raydium (AMM v4 + CLMM)
 * for a token pair, including intermediate routing pools.
 *
 * Both DEXes are queried in parallel. Results are merged and deduplicated
 * by pool address (unique across DEXes since they use different programs).
 */
async function discoverAllPools(
	baseToken: string,
	quoteToken: string,
	includeRouting: boolean,
): Promise<PoolDiscoveryResult> {
	const [orcaResult, raydiumResult] = await Promise.all([
		discoverOrcaPoolsForPair(baseToken, quoteToken, includeRouting),
		discoverRaydiumPoolsForPair(baseToken, quoteToken, includeRouting),
	]);

	// Merge results — pool addresses are unique across DEXes
	const pools = [...orcaResult.pools, ...raydiumResult.pools];
	const tokenMetas = new Map([
		...orcaResult.tokenMetas,
		...raydiumResult.tokenMetas,
	]);

	return {
		pools,
		tokenMetas,
		directCount: orcaResult.directCount + raydiumResult.directCount,
		routingCount: orcaResult.routingCount + raydiumResult.routingCount,
	};
}

// ---------------------------------------------------------------------------
// Normalizer
// ---------------------------------------------------------------------------

export const solDefiNormalizer: ConnectorNormalizer = {
	async resolveFilter(
		filter: Record<string, unknown>,
	): Promise<ConnectorNormalizerResult> {
		const baseToken = filter.baseToken as string;
		const quoteToken = filter.quoteToken as string;

		// Determine whether to include routing intermediate pools.
		//
		// Routing pools (SOL/USDC, USDC/USDT, etc.) are only useful for
		// catching multi-hop Jupiter/Titan swap routes. Liquidity add/remove
		// always happens on the direct pool for the requested pair, so
		// subscribing to routing pools for a liquidity-only filter only
		// introduces false positives from aggregator swaps clipping those
		// pools as intermediate hops.
		//
		// Rule: include routing pools iff the filter is interested in swaps
		// (or doesn't specify event types, which defaults to all).
		const eventTypes = filter.eventTypes as SolDefiEventType[] | undefined;
		const includeRouting =
			!Array.isArray(eventTypes) ||
			eventTypes.length === 0 ||
			eventTypes.includes("swap");

		// Discover pools across all supported DEXes (Orca + Raydium)
		const { pools, tokenMetas, directCount, routingCount } =
			await discoverAllPools(baseToken, quoteToken, includeRouting);

		if (pools.length === 0) {
			throw new HTTPException(422, {
				message: `No pools found for token pair ${baseToken} / ${quoteToken}. Ensure both token mints are correct and the pair has active liquidity on Orca Whirlpool or Raydium.`,
			});
		}

		// Get token metadata (discovered from pool API responses)
		const baseTokenMeta = tokenMetas.get(baseToken) ?? {
			mint: baseToken,
			decimals: 9,
			symbol: baseToken.slice(0, 6),
			name: baseToken.slice(0, 6),
		};
		const quoteTokenMeta = tokenMetas.get(quoteToken) ?? {
			mint: quoteToken,
			decimals: 6,
			symbol: quoteToken.slice(0, 6),
			name: quoteToken.slice(0, 6),
		};

		const vaultAddresses = pools.flatMap((p) => [p.baseVault, p.quoteVault]);

		logger.info(
			{
				baseToken: `${baseTokenMeta.symbol} (${baseTokenMeta.mint})`,
				quoteToken: `${quoteTokenMeta.symbol} (${quoteTokenMeta.mint})`,
				eventTypes: eventTypes ?? "all",
				includeRouting,
				directPools: directCount,
				routingPools: routingCount,
				totalPools: pools.length,
				vaultCount: vaultAddresses.length,
				dexes: [...new Set(pools.map((p) => p.dex))],
			},
			"Sol-DeFi normalizer: discovered pools (Orca + Raydium)",
		);

		// Prefix enriched-only keys with `_` so the processor's connector-level
		// filter check (which compares every non-`_` key against event.meta) skips them.
		// Only `baseToken` and `quoteToken` should be matched against event.meta.
		return {
			filter: {
				baseToken,
				quoteToken,
				_eventTypes: filter.eventTypes,
				_baseTokenMeta: baseTokenMeta,
				_quoteTokenMeta: quoteTokenMeta,
				_pools: pools,
			},
		};
	},

	preprocessMatcher(
		_event: CanonicalEvent,
		matcherConfig: Record<string, unknown>,
	): Record<string, unknown> {
		// No-op — matcher conditions operate directly on event fields
		return matcherConfig;
	},
};
