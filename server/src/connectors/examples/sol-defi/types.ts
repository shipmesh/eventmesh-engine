export type SolDefiEventType = "swap" | "liquidity_add" | "liquidity_remove";

export type SolDefiDex = "orca_whirlpool" | "raydium_amm" | "raydium_clmm";

export const ALL_DEXES: SolDefiDex[] = [
	"orca_whirlpool",
	"raydium_amm",
	"raydium_clmm",
];

/** What the agent provides (raw filter before enrichment) */
export interface SolDefiFilter {
	baseToken: string; // token mint address
	quoteToken: string; // token mint address
	eventTypes: SolDefiEventType[];
}

export interface TokenMeta {
	mint: string;
	decimals: number;
	symbol: string;
	name: string;
}

/** A discovered pool with its vault addresses */
export interface PoolInfo {
	address: string;
	dex: SolDefiDex;
	/** Vault token account for the base token (in accountKeys of every swap tx) */
	baseVault: string;
	/** Vault token account for the quote token */
	quoteVault: string;
}

/**
 * Enriched filter persisted with the connector rule.
 *
 * Keys prefixed with `_` are skipped by the processor's connector-level filter check
 * (which compares filter keys against event.meta). Only `baseToken` and `quoteToken`
 * are matched against event.meta at the connector level.
 */
export interface SolDefiEnrichedFilter {
	baseToken: string;
	quoteToken: string;
	_eventTypes?: SolDefiEventType[];
	_baseTokenMeta: TokenMeta;
	_quoteTokenMeta: TokenMeta;
	/** Discovered pools — vault addresses are used for Helius subscription */
	_pools: PoolInfo[];
}

/** Unified event fields for all sol-defi event types */
export interface SolDefiEventFields {
	type: SolDefiEventType;
	side: "buy" | "sell" | null; // null for liquidity events
	baseToken: string; // mint address
	quoteToken: string; // mint address
	baseAmount: number; // human-readable (adjusted for decimals)
	quoteAmount: number; // human-readable
	effectivePrice: number | null; // quoteAmount / baseAmount, null for liquidity
	wallet: string; // transaction signer
	dex: string | null; // which DEX program was involved (if detectable)
}

/**
 * Maps known DEX program IDs to human-readable names.
 * Used by the parser to detect which DEX executed a trade.
 * Includes all programs for detection, even ones we don't support for subscriptions yet.
 */
export const DEX_PROGRAMS: Record<string, string> = {
	"675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": "raydium_amm",
	CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: "raydium_clmm",
	whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: "orca_whirlpool",
	LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: "meteora_dlmm",
	PSwapMdSai8tjrEXcxFeQth87xC4rRsa4VA5mhGhXkP: "pumpswap",
	JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: "jupiter",
};

/** Reverse lookup: DEX identifier -> program address (subscription-supported DEXes only) */
export const DEX_PROGRAM_ADDRESSES: Record<SolDefiDex, string> = {
	orca_whirlpool: "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
	raydium_amm: "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
	raydium_clmm: "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
};
