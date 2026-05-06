import type { CanonicalEvent } from "../../types";
import type { SolDefiEventFields, SolDefiEventType } from "./types";
import { DEX_PROGRAMS } from "./types";
import type { TokenPairMeta } from "./pool-registry";

/** Native SOL mint address (Wrapped SOL) */
const WSOL_MINT = "So11111111111111111111111111111111111111112";

interface TokenBalance {
	mint: string;
	owner: string;
	uiTokenAmount: {
		uiAmount: number | null;
		amount: string;
		decimals: number;
	};
}

interface HeliusTransaction {
	signature: string;
	transaction: {
		/**
		 * In "accounts" mode, accountKeys is at transaction.accountKeys (no message wrapper).
		 * In "full" mode, accountKeys is at transaction.message.accountKeys.
		 * We support both shapes.
		 */
		accountKeys?: Array<string | { pubkey: string }>;
		message?: {
			accountKeys: Array<string | { pubkey: string }>;
		};
	};
	meta: {
		err: unknown;
		preTokenBalances: TokenBalance[];
		postTokenBalances: TokenBalance[];
		/** Native SOL lamport balances (indexed by accountKeys position) */
		preBalances?: number[];
		postBalances?: number[];
		/** Transaction fee in lamports */
		fee?: number;
	};
}

function getAccountKey(key: string | { pubkey: string }): string {
	return typeof key === "string" ? key : key.pubkey;
}

/**
 * Sum token balances for a given (owner, mint) pair.
 * A wallet may have multiple token accounts for the same mint
 * (e.g., temporary accounts during Jupiter routing).
 */
function sumBalance(
	balances: TokenBalance[],
	owner: string,
	mint: string,
): number {
	let total = 0;
	for (const b of balances) {
		if (b.owner === owner && b.mint === mint) {
			total += b.uiTokenAmount.uiAmount ?? 0;
		}
	}
	return total;
}

/**
 * Compute the native SOL balance change for the signer (account index 0),
 * excluding the transaction fee. Returns the change in SOL (not lamports).
 *
 * This is needed because DEX programs auto-wrap/unwrap SOL using temporary
 * WSOL token accounts that open and close within the same transaction.
 * These temp accounts are invisible in preTokenBalances/postTokenBalances,
 * but the native SOL change captures the actual amount sent/received.
 */
function getNativeSOLDelta(meta: HeliusTransaction["meta"]): number {
	const preBalances = meta.preBalances;
	const postBalances = meta.postBalances;

	if (!preBalances?.length || !postBalances?.length) return 0;

	const pre = preBalances[0] ?? 0;
	const post = postBalances[0] ?? 0;
	const fee = meta.fee ?? 0;

	// Add fee back to get net SOL change excluding fee
	// (fee is always deducted from signer's lamport balance)
	return (post - pre + fee) / 1e9;
}

/**
 * Detect which DEX program was involved in the transaction
 * by checking which known DEX program addresses appear in the account keys.
 */
function detectDex(
	accountKeys: Array<string | { pubkey: string }>,
): string | null {
	for (const key of accountKeys) {
		const addr = getAccountKey(key);
		const dex = DEX_PROGRAMS[addr];
		if (dex) return dex;
	}
	return null;
}

/**
 * Parse a Helius enhanced transaction into a CanonicalEvent.
 *
 * Uses signer-based balance diffs (not pool-based) so that multi-hop
 * routed trades (e.g., Jupiter SOL -> TDCCP -> USDC) are correctly
 * detected as a single SOL/USDC trade.
 *
 * For native SOL (WSOL), DEX programs create temporary token accounts
 * that are invisible in preTokenBalances/postTokenBalances. When the
 * token balance delta is zero for WSOL, we fall back to the native
 * SOL lamport balance change (preBalances/postBalances minus fee).
 *
 * Classification logic (from the signer's perspective):
 * - base decreased, quote increased -> swap (signer sold base) -> side = "sell"
 * - base increased, quote decreased -> swap (signer bought base) -> side = "buy"
 * - both decreased -> liquidity_add (signer deposited into pool)
 * - both increased -> liquidity_remove (signer withdrew from pool)
 */
export function parseTransaction(
	tx: HeliusTransaction,
	pairMeta: TokenPairMeta,
): CanonicalEvent | null {
	// Guard: bail if meta is missing (malformed payload)
	if (!tx.meta) {
		return null;
	}

	// Skip failed transactions (should be filtered by transactionSubscribe config, but defensive)
	if (tx.meta.err !== null && tx.meta.err !== undefined) {
		return null;
	}

	const baseMint = pairMeta.baseToken.mint;
	const quoteMint = pairMeta.quoteToken.mint;

	// Extract signer (fee payer = first account key)
	// Support both "accounts" mode (accountKeys at transaction level)
	// and "full" mode (accountKeys inside transaction.message)
	const accountKeys =
		tx.transaction?.accountKeys ?? tx.transaction?.message?.accountKeys ?? [];
	const firstKey = accountKeys[0];
	const wallet = firstKey ? getAccountKey(firstKey) : "unknown";

	// Calculate signer's net balance change for base and quote tokens
	const preBase = sumBalance(tx.meta.preTokenBalances ?? [], wallet, baseMint);
	const postBase = sumBalance(
		tx.meta.postTokenBalances ?? [],
		wallet,
		baseMint,
	);
	const preQuote = sumBalance(
		tx.meta.preTokenBalances ?? [],
		wallet,
		quoteMint,
	);
	const postQuote = sumBalance(
		tx.meta.postTokenBalances ?? [],
		wallet,
		quoteMint,
	);

	let baseDelta = postBase - preBase;
	let quoteDelta = postQuote - preQuote;

	// Handle native SOL: when the token balance delta is 0 for WSOL,
	// fall back to the native SOL lamport change. This catches auto-wrap/unwrap
	// where temporary WSOL accounts are created and closed in the same tx.
	if (baseMint === WSOL_MINT && baseDelta === 0) {
		baseDelta = getNativeSOLDelta(tx.meta);
	}
	if (quoteMint === WSOL_MINT && quoteDelta === 0) {
		quoteDelta = getNativeSOLDelta(tx.meta);
	}

	// Skip if both deltas are zero — no meaningful event
	if (baseDelta === 0 && quoteDelta === 0) {
		return null;
	}

	// Skip if only one token changed — not a complete pair event
	if (baseDelta === 0 || quoteDelta === 0) {
		return null;
	}

	// Classify by delta direction (signer's perspective)
	let type: SolDefiEventType;
	let side: "buy" | "sell" | null = null;

	if (baseDelta < 0 && quoteDelta > 0) {
		// Signer lost base, gained quote -> sold base
		type = "swap";
		side = "sell";
	} else if (baseDelta > 0 && quoteDelta < 0) {
		// Signer gained base, lost quote -> bought base
		type = "swap";
		side = "buy";
	} else if (baseDelta < 0 && quoteDelta < 0) {
		// Signer lost both -> deposited into pool
		type = "liquidity_add";
	} else {
		// baseDelta > 0 && quoteDelta > 0 -> withdrew from pool
		type = "liquidity_remove";
	}

	const baseAmount = Math.abs(baseDelta);
	const quoteAmount = Math.abs(quoteDelta);
	const effectivePrice =
		type === "swap" && baseAmount > 0 ? quoteAmount / baseAmount : null;

	// Detect which DEX executed the trade
	const dex = detectDex(accountKeys);

	const fields: Record<string, unknown> = {
		type,
		side,
		baseToken: baseMint,
		quoteToken: quoteMint,
		baseAmount,
		quoteAmount,
		effectivePrice,
		wallet,
		dex,
	} satisfies SolDefiEventFields;

	// Build human-readable text
	const baseSymbol = pairMeta.baseToken.symbol;
	const quoteSymbol = pairMeta.quoteToken.symbol;
	const dexName = dex ? formatDexName(dex) : "Solana DEX";
	const text = buildText(
		type,
		side,
		baseAmount,
		quoteAmount,
		baseSymbol,
		quoteSymbol,
		dexName,
		effectivePrice,
		wallet,
	);

	return {
		id: tx.signature,
		connectorId: "sol-defi",
		type,
		timestamp: new Date().toISOString(),
		meta: {
			baseToken: baseMint,
			quoteToken: quoteMint,
			dex,
		},
		text,
		fields,
	};
}

function formatDexName(dex: string): string {
	const names: Record<string, string> = {
		raydium_amm: "Raydium AMM",
		raydium_clmm: "Raydium CLMM",
		orca_whirlpool: "Orca Whirlpool",
		meteora_dlmm: "Meteora DLMM",
		pumpswap: "PumpSwap",
		jupiter: "Jupiter",
	};
	return names[dex] ?? dex;
}

function formatAmount(amount: number): string {
	return amount.toLocaleString("en-US", {
		maximumFractionDigits: 4,
		minimumFractionDigits: 0,
	});
}

function buildText(
	type: SolDefiEventType,
	side: "buy" | "sell" | null,
	baseAmount: number,
	quoteAmount: number,
	baseSymbol: string,
	quoteSymbol: string,
	dexName: string,
	effectivePrice: number | null,
	wallet: string,
): string {
	if (type === "swap" && side) {
		const verb = side === "buy" ? "Bought" : "Sold";
		const priceStr =
			effectivePrice !== null
				? ` (price: ${formatAmount(effectivePrice)} ${quoteSymbol}/${baseSymbol})`
				: "";
		return `Swap: ${wallet} ${verb} ${formatAmount(baseAmount)} ${baseSymbol} for ${formatAmount(quoteAmount)} ${quoteSymbol} on ${dexName}${priceStr}`;
	}

	if (type === "liquidity_add") {
		return `Liquidity added: ${wallet} deposited ${formatAmount(baseAmount)} ${baseSymbol} + ${formatAmount(quoteAmount)} ${quoteSymbol} on ${dexName}`;
	}

	// liquidity_remove
	return `Liquidity removed: ${wallet} withdrew ${formatAmount(baseAmount)} ${baseSymbol} + ${formatAmount(quoteAmount)} ${quoteSymbol} on ${dexName}`;
}

export type { HeliusTransaction };
