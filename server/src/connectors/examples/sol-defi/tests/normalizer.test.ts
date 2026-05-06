import { describe, expect, it } from "bun:test";
import { HTTPException } from "hono/http-exception";
import { solDefiNormalizer } from "../normalizer";
import type { PoolInfo, TokenMeta } from "../types";
import { ALL_DEXES } from "../types";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const USDG_MINT = "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH";

// These tests hit the real Orca + Raydium APIs — no mock, no API key needed.
describe("solDefiNormalizer (integration — Orca + Raydium APIs)", () => {
	it("resolves SOL/USDC pools with vault addresses and token metadata", async () => {
		const result = await solDefiNormalizer.resolveFilter({
			baseToken: SOL_MINT,
			quoteToken: USDC_MINT,
			eventTypes: ["swap"],
		});

		const enrichedFilter = result.filter;

		// Base token metadata should be resolved from Orca
		const baseTokenMeta = enrichedFilter._baseTokenMeta as TokenMeta;
		expect(baseTokenMeta).toBeDefined();
		expect(baseTokenMeta.mint).toBe(SOL_MINT);
		expect(typeof baseTokenMeta.decimals).toBe("number");
		expect(baseTokenMeta.decimals).toBe(9);
		expect(typeof baseTokenMeta.symbol).toBe("string");

		// Quote token metadata should be resolved
		const quoteTokenMeta = enrichedFilter._quoteTokenMeta as TokenMeta;
		expect(quoteTokenMeta).toBeDefined();
		expect(quoteTokenMeta.mint).toBe(USDC_MINT);
		expect(typeof quoteTokenMeta.decimals).toBe("number");
		expect(quoteTokenMeta.decimals).toBe(6);

		// Pools should be discovered with vault addresses
		const pools = enrichedFilter._pools as PoolInfo[];
		expect(pools).toBeDefined();
		expect(Array.isArray(pools)).toBe(true);
		expect(pools.length).toBeGreaterThan(0);

		// Each pool should have vault addresses and a supported DEX
		for (const pool of pools) {
			expect(pool.address).toBeTruthy();
			expect(ALL_DEXES).toContain(pool.dex);
			expect(pool.baseVault).toBeTruthy();
			expect(pool.quoteVault).toBeTruthy();
			// Vault addresses should be different from each other
			expect(pool.baseVault).not.toBe(pool.quoteVault);
		}
	}, 30_000);

	it("discovers routing pools for SOL/USDG (multi-hop via USDC)", async () => {
		const result = await solDefiNormalizer.resolveFilter({
			baseToken: SOL_MINT,
			quoteToken: USDG_MINT,
			eventTypes: ["swap"],
		});

		const enrichedFilter = result.filter;
		const pools = enrichedFilter._pools as PoolInfo[];

		expect(pools).toBeDefined();
		expect(pools.length).toBeGreaterThan(0);

		// Should have routing pools (USDC/USDG, SOL/USDC) in addition to any direct SOL/USDG pools
		const vaultAddresses = pools.flatMap((p: PoolInfo) => [
			p.baseVault,
			p.quoteVault,
		]);
		// With routing pools, we expect more vaults than just direct pools
		expect(vaultAddresses.length).toBeGreaterThanOrEqual(4);

		// Token metadata should resolve correctly
		const baseMeta = enrichedFilter._baseTokenMeta as TokenMeta;
		expect(baseMeta.mint).toBe(SOL_MINT);
		expect(baseMeta.symbol).toBeTruthy();

		const quoteMeta = enrichedFilter._quoteTokenMeta as TokenMeta;
		expect(quoteMeta.mint).toBe(USDG_MINT);
		expect(quoteMeta.symbol).toBeTruthy();
	}, 30_000);

	it("omits routing pools when the filter only asks for liquidity events", async () => {
		// Swap filter on SOL/USDC: should include both direct SOL/USDC pools
		// and routing intermediate pools (SOL/USDT, USDC/USDT, etc.).
		const swapResult = await solDefiNormalizer.resolveFilter({
			baseToken: SOL_MINT,
			quoteToken: USDC_MINT,
			eventTypes: ["swap"],
		});
		const swapPools = swapResult.filter._pools as PoolInfo[];

		// Liquidity-only filter on SOL/USDC: direct pools only — routing
		// intermediate pools shouldn't be fetched or subscribed to, since
		// LP adds/removes always target the direct pool of the requested pair.
		const liquidityResult = await solDefiNormalizer.resolveFilter({
			baseToken: SOL_MINT,
			quoteToken: USDC_MINT,
			eventTypes: ["liquidity_add", "liquidity_remove"],
		});
		const liquidityPools = liquidityResult.filter._pools as PoolInfo[];

		expect(liquidityPools.length).toBeGreaterThan(0);
		// Liquidity-only must not include any pool that wasn't already a
		// direct-pool candidate in the swap result — the narrower set is
		// strictly a subset.
		expect(liquidityPools.length).toBeLessThan(swapPools.length);

		// Each remaining pool must be on the exact SOL/USDC pair: every
		// vault address should appear in the swap result too (pool
		// addresses are deterministic per-DEX-per-pair).
		const swapPoolIds = new Set(swapPools.map((p) => p.address));
		for (const pool of liquidityPools) {
			expect(swapPoolIds.has(pool.address)).toBe(true);
		}
	}, 60_000);

	it("rejects an unknown token pair (no pools on any DEX)", async () => {
		try {
			await solDefiNormalizer.resolveFilter({
				// Use a clearly bogus mint that won't have any Orca pools
				baseToken: "11111111111111111111111111111111",
				quoteToken: "22222222222222222222222222222222",
				eventTypes: ["swap"],
			});
			expect(true).toBe(false);
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	}, 15_000);
});

describe("solDefiNormalizer.preprocessMatcher", () => {
	it("passes through matcher config unchanged (no-op)", () => {
		const event = {
			id: "test",
			connectorId: "sol-defi",
			type: "swap",
			timestamp: new Date().toISOString(),
			meta: {},
			text: null,
			fields: { type: "swap", effectivePrice: 80 },
		};

		const config = { conditions: [{ effectivePrice: { $lte: 80 } }] };
		const result = solDefiNormalizer.preprocessMatcher(event, config);

		expect(result).toEqual(config);
	});
});
