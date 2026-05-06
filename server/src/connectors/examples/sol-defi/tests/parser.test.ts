import { describe, expect, it } from "bun:test";
import { parseTransaction } from "../parser";
import type { TokenPairMeta } from "../pool-registry";

const BASE_MINT = "So11111111111111111111111111111111111111112";
const QUOTE_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WALLET = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

/** Raydium AMM program ID */
const RAYDIUM_AMM = "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8";
/** Jupiter program ID */
const JUPITER = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";

const pairMeta: TokenPairMeta = {
	baseToken: {
		mint: BASE_MINT,
		decimals: 9,
		symbol: "SOL",
		name: "Wrapped SOL",
	},
	quoteToken: {
		mint: QUOTE_MINT,
		decimals: 6,
		symbol: "USDC",
		name: "USD Coin",
	},
};

/**
 * Build a mock Helius transaction using signer-based balances.
 * Balances are from the signer's (wallet's) perspective.
 */
function makeTx(opts: {
	signature?: string;
	err?: unknown;
	preBase?: number;
	postBase?: number;
	preQuote?: number;
	postQuote?: number;
	wallet?: string;
	/** Extra account keys to include (e.g., DEX program addresses) */
	extraKeys?: string[];
}) {
	const wallet = opts.wallet ?? WALLET;
	return {
		signature: opts.signature ?? "5abc123def456",
		transaction: {
			message: {
				accountKeys: [wallet, ...(opts.extraKeys ?? [])],
			},
		},
		meta: {
			err: opts.err ?? null,
			preBalances: undefined as number[] | undefined,
			postBalances: undefined as number[] | undefined,
			fee: undefined as number | undefined,
			preTokenBalances: [
				{
					mint: BASE_MINT,
					owner: wallet,
					uiTokenAmount: {
						uiAmount: opts.preBase ?? 100,
						amount: "100000000000",
						decimals: 9,
					},
				},
				{
					mint: QUOTE_MINT,
					owner: wallet,
					uiTokenAmount: {
						uiAmount: opts.preQuote ?? 8000,
						amount: "8000000000",
						decimals: 6,
					},
				},
			],
			postTokenBalances: [
				{
					mint: BASE_MINT,
					owner: wallet,
					uiTokenAmount: {
						uiAmount: opts.postBase ?? 100,
						amount: "100000000000",
						decimals: 9,
					},
				},
				{
					mint: QUOTE_MINT,
					owner: wallet,
					uiTokenAmount: {
						uiAmount: opts.postQuote ?? 8000,
						amount: "8000000000",
						decimals: 6,
					},
				},
			],
		},
	};
}

describe("parseTransaction (signer-based)", () => {
	it("classifies a swap sell (signer lost base, gained quote)", () => {
		const tx = makeTx({
			preBase: 200,
			postBase: 100,
			preQuote: 0,
			postQuote: 8000,
			extraKeys: [RAYDIUM_AMM],
		});

		const event = parseTransaction(tx, pairMeta);

		expect(event).not.toBeNull();
		expect(event?.connectorId).toBe("sol-defi");
		expect(event?.type).toBe("swap");
		expect(event?.id).toBe("5abc123def456");

		const fields = event?.fields as Record<string, unknown>;
		expect(fields.type).toBe("swap");
		expect(fields.side).toBe("sell");
		expect(fields.baseAmount).toBe(100);
		expect(fields.quoteAmount).toBe(8000);
		expect(fields.effectivePrice).toBe(80); // 8000 / 100
		expect(fields.wallet).toBe(WALLET);
		expect(fields.baseToken).toBe(BASE_MINT);
		expect(fields.quoteToken).toBe(QUOTE_MINT);
		expect(fields.dex).toBe("raydium_amm");
	});

	it("classifies a swap buy (signer gained base, lost quote)", () => {
		const tx = makeTx({
			preBase: 100,
			postBase: 200,
			preQuote: 16000,
			postQuote: 8000,
			extraKeys: [RAYDIUM_AMM],
		});

		const event = parseTransaction(tx, pairMeta);

		expect(event).not.toBeNull();
		const fields = event?.fields as Record<string, unknown>;
		expect(fields.type).toBe("swap");
		expect(fields.side).toBe("buy");
		expect(fields.baseAmount).toBe(100);
		expect(fields.quoteAmount).toBe(8000);
		expect(fields.effectivePrice).toBe(80);
	});

	it("classifies liquidity add (signer lost both tokens)", () => {
		const tx = makeTx({
			preBase: 1000,
			postBase: 500,
			preQuote: 80000,
			postQuote: 40000,
			extraKeys: [RAYDIUM_AMM],
		});

		const event = parseTransaction(tx, pairMeta);

		expect(event).not.toBeNull();
		expect(event?.type).toBe("liquidity_add");

		const fields = event?.fields as Record<string, unknown>;
		expect(fields.type).toBe("liquidity_add");
		expect(fields.side).toBeNull();
		expect(fields.baseAmount).toBe(500);
		expect(fields.quoteAmount).toBe(40000);
		expect(fields.effectivePrice).toBeNull();
	});

	it("classifies liquidity remove (signer gained both tokens)", () => {
		const tx = makeTx({
			preBase: 100,
			postBase: 300,
			preQuote: 8000,
			postQuote: 24000,
			extraKeys: [RAYDIUM_AMM],
		});

		const event = parseTransaction(tx, pairMeta);

		expect(event).not.toBeNull();
		expect(event?.type).toBe("liquidity_remove");

		const fields = event?.fields as Record<string, unknown>;
		expect(fields.type).toBe("liquidity_remove");
		expect(fields.side).toBeNull();
		expect(fields.baseAmount).toBe(200);
		expect(fields.quoteAmount).toBe(16000);
		expect(fields.effectivePrice).toBeNull();
	});

	it("skips when both deltas are zero", () => {
		const tx = makeTx({
			preBase: 100,
			postBase: 100,
			preQuote: 8000,
			postQuote: 8000,
		});

		const event = parseTransaction(tx, pairMeta);
		expect(event).toBeNull();
	});

	it("skips when only one token changed", () => {
		const tx = makeTx({
			preBase: 100,
			postBase: 200,
			preQuote: 8000,
			postQuote: 8000,
		});

		const event = parseTransaction(tx, pairMeta);
		expect(event).toBeNull();
	});

	it("skips failed transactions", () => {
		const tx = makeTx({
			err: { InstructionError: [0, "Custom"] },
			preBase: 200,
			postBase: 100,
			preQuote: 0,
			postQuote: 8000,
		});

		const event = parseTransaction(tx, pairMeta);
		expect(event).toBeNull();
	});

	it("detects DEX from account keys (Jupiter)", () => {
		const tx = makeTx({
			preBase: 200,
			postBase: 100,
			preQuote: 0,
			postQuote: 8000,
			extraKeys: [JUPITER],
		});

		const event = parseTransaction(tx, pairMeta);
		expect(event).not.toBeNull();

		const fields = event?.fields as Record<string, unknown>;
		expect(fields.dex).toBe("jupiter");
	});

	it("returns null dex when no recognized program in keys", () => {
		const tx = makeTx({
			preBase: 200,
			postBase: 100,
			preQuote: 0,
			postQuote: 8000,
			extraKeys: ["SomeUnknownProgram111111111111111111111111"],
		});

		const event = parseTransaction(tx, pairMeta);
		expect(event).not.toBeNull();

		const fields = event?.fields as Record<string, unknown>;
		expect(fields.dex).toBeNull();
	});

	it("handles multi-hop routed trade (net balance diff)", () => {
		// Jupiter route: SOL -> intermediate -> USDC
		// Only the net effect on the signer matters
		const wallet = WALLET;
		const INTERMEDIATE_MINT = "IntermediateMint111111111111111111111111";

		const tx = {
			signature: "multiHopSig123",
			transaction: {
				message: {
					accountKeys: [wallet, JUPITER],
				},
			},
			meta: {
				err: null,
				preTokenBalances: [
					{
						mint: BASE_MINT,
						owner: wallet,
						uiTokenAmount: {
							uiAmount: 10,
							amount: "10000000000",
							decimals: 9,
						},
					},
					{
						mint: QUOTE_MINT,
						owner: wallet,
						uiTokenAmount: {
							uiAmount: 0,
							amount: "0",
							decimals: 6,
						},
					},
					// Intermediate token — nets to zero on the signer
					{
						mint: INTERMEDIATE_MINT,
						owner: wallet,
						uiTokenAmount: {
							uiAmount: 0,
							amount: "0",
							decimals: 9,
						},
					},
				],
				postTokenBalances: [
					{
						mint: BASE_MINT,
						owner: wallet,
						uiTokenAmount: {
							uiAmount: 0,
							amount: "0",
							decimals: 9,
						},
					},
					{
						mint: QUOTE_MINT,
						owner: wallet,
						uiTokenAmount: {
							uiAmount: 800,
							amount: "800000000",
							decimals: 6,
						},
					},
					// Intermediate token nets to zero
					{
						mint: INTERMEDIATE_MINT,
						owner: wallet,
						uiTokenAmount: {
							uiAmount: 0,
							amount: "0",
							decimals: 9,
						},
					},
				],
			},
		};

		const event = parseTransaction(tx, pairMeta);

		expect(event).not.toBeNull();
		expect(event?.type).toBe("swap");

		const fields = event?.fields as Record<string, unknown>;
		expect(fields.side).toBe("sell");
		expect(fields.baseAmount).toBe(10);
		expect(fields.quoteAmount).toBe(800);
		expect(fields.effectivePrice).toBe(80);
		expect(fields.dex).toBe("jupiter");
	});

	it("sums multiple token accounts for the same mint (same owner)", () => {
		// Signer has two SOL token accounts (e.g., temp account during Jupiter swap)
		const wallet = WALLET;

		const tx = {
			signature: "multiAccountSig",
			transaction: {
				message: {
					accountKeys: [wallet, JUPITER],
				},
			},
			meta: {
				err: null,
				preTokenBalances: [
					{
						mint: BASE_MINT,
						owner: wallet,
						uiTokenAmount: {
							uiAmount: 8,
							amount: "8000000000",
							decimals: 9,
						},
					},
					{
						mint: BASE_MINT,
						owner: wallet,
						uiTokenAmount: {
							uiAmount: 2,
							amount: "2000000000",
							decimals: 9,
						},
					},
					{
						mint: QUOTE_MINT,
						owner: wallet,
						uiTokenAmount: {
							uiAmount: 0,
							amount: "0",
							decimals: 6,
						},
					},
				],
				postTokenBalances: [
					{
						mint: BASE_MINT,
						owner: wallet,
						uiTokenAmount: {
							uiAmount: 0,
							amount: "0",
							decimals: 9,
						},
					},
					{
						mint: BASE_MINT,
						owner: wallet,
						uiTokenAmount: {
							uiAmount: 0,
							amount: "0",
							decimals: 9,
						},
					},
					{
						mint: QUOTE_MINT,
						owner: wallet,
						uiTokenAmount: {
							uiAmount: 800,
							amount: "800000000",
							decimals: 6,
						},
					},
				],
			},
		};

		const event = parseTransaction(tx, pairMeta);

		expect(event).not.toBeNull();
		const fields = event?.fields as Record<string, unknown>;
		expect(fields.type).toBe("swap");
		expect(fields.side).toBe("sell");
		expect(fields.baseAmount).toBe(10); // 8+2 pre, 0+0 post = -10
		expect(fields.quoteAmount).toBe(800);
	});

	it("generates human-readable text for sell swap with wallet address", () => {
		const tx = makeTx({
			preBase: 10100,
			postBase: 100,
			preQuote: 0,
			postQuote: 800000,
			extraKeys: [RAYDIUM_AMM],
		});

		const event = parseTransaction(tx, pairMeta);
		expect(event).not.toBeNull();
		expect(event?.text).toContain("Swap:");
		expect(event?.text).toContain("Sold");
		expect(event?.text).toContain("SOL");
		expect(event?.text).toContain("USDC");
		expect(event?.text).toContain("Raydium AMM");
		expect(event?.text).toContain(WALLET);
	});

	it("generates human-readable text for liquidity add with wallet address", () => {
		const tx = makeTx({
			preBase: 1000,
			postBase: 500,
			preQuote: 80000,
			postQuote: 40000,
			extraKeys: [RAYDIUM_AMM],
		});

		const event = parseTransaction(tx, pairMeta);
		expect(event).not.toBeNull();
		expect(event?.text).toContain("Liquidity added:");
		expect(event?.text).toContain("deposited");
		expect(event?.text).toContain("SOL");
		expect(event?.text).toContain("USDC");
		expect(event?.text).toContain(WALLET);
	});

	it("generates human-readable text for liquidity remove with wallet address", () => {
		const tx = makeTx({
			preBase: 100,
			postBase: 300,
			preQuote: 8000,
			postQuote: 24000,
			extraKeys: [RAYDIUM_AMM],
		});

		const event = parseTransaction(tx, pairMeta);
		expect(event).not.toBeNull();
		expect(event?.text).toContain("Liquidity removed:");
		expect(event?.text).toContain("withdrew");
		expect(event?.text).toContain("SOL");
		expect(event?.text).toContain("USDC");
		expect(event?.text).toContain(WALLET);
	});

	it("includes token pair info in event meta", () => {
		const tx = makeTx({
			preBase: 200,
			postBase: 100,
			preQuote: 0,
			postQuote: 8000,
			extraKeys: [RAYDIUM_AMM],
		});

		const event = parseTransaction(tx, pairMeta);
		expect(event).not.toBeNull();
		expect(event?.meta.baseToken).toBe(BASE_MINT);
		expect(event?.meta.quoteToken).toBe(QUOTE_MINT);
		expect(event?.meta.dex).toBe("raydium_amm");
	});

	it("falls back to native SOL delta when WSOL token balance is zero (auto-wrap/unwrap)", () => {
		// Simulates: user swaps native SOL → USDG via Orca
		// Temp WSOL account opens and closes in the same tx → invisible in token balances
		// Native SOL change: -0.014 SOL (in preBalances/postBalances)
		// USDG change: +1.2 (in token balances)
		const wallet = WALLET;
		const USDG_MINT = "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH";

		const usdgPairMeta: TokenPairMeta = {
			baseToken: {
				mint: BASE_MINT, // SOL
				decimals: 9,
				symbol: "SOL",
				name: "Wrapped SOL",
			},
			quoteToken: {
				mint: USDG_MINT,
				decimals: 6,
				symbol: "USDG",
				name: "Global Dollar",
			},
		};

		const tx = {
			signature: "nativeSOLSwap123",
			transaction: {
				message: {
					accountKeys: [wallet, "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc"],
				},
			},
			meta: {
				err: null,
				preTokenBalances: [
					// No WSOL entry for signer (temp account doesn't exist yet)
					{
						mint: USDG_MINT,
						owner: wallet,
						uiTokenAmount: { uiAmount: 0, amount: "0", decimals: 6 },
					},
				],
				postTokenBalances: [
					// No WSOL entry for signer (temp account was closed)
					{
						mint: USDG_MINT,
						owner: wallet,
						uiTokenAmount: { uiAmount: 1.2, amount: "1200000", decimals: 6 },
					},
				],
				// Native SOL: signer spent 0.014 SOL + 0.000005 fee
				preBalances: [1_000_000_000], // 1.0 SOL
				postBalances: [985_995_000], // 0.985995 SOL (lost 0.014 + 0.000005 fee)
				fee: 5000, // 0.000005 SOL
			},
		};

		const event = parseTransaction(tx, usdgPairMeta);

		expect(event).not.toBeNull();
		expect(event?.type).toBe("swap");

		const fields = event?.fields as Record<string, unknown>;
		expect(fields.type).toBe("swap");
		expect(fields.side).toBe("sell");
		expect(fields.quoteAmount).toBe(1.2);
		// Base amount should come from native SOL delta: (985995000 - 1000000000 + 5000) / 1e9 = -0.014
		expect(fields.baseAmount).toBeCloseTo(0.014, 6);
		expect(fields.dex).toBe("orca_whirlpool");
	});

	it("uses WSOL token balance when it IS non-zero (persistent WSOL account)", () => {
		// User has a persistent WSOL account, so token balances DO reflect the change
		const wallet = WALLET;

		const tx = makeTx({
			preBase: 200,
			postBase: 100,
			preQuote: 0,
			postQuote: 8000,
			extraKeys: [RAYDIUM_AMM],
		});

		// Also add native SOL balances (should be IGNORED since token delta is non-zero)
		tx.meta.preBalances = [5_000_000_000];
		tx.meta.postBalances = [4_999_995_000];
		tx.meta.fee = 5000;

		const event = parseTransaction(tx, pairMeta);

		expect(event).not.toBeNull();
		const fields = event?.fields as Record<string, unknown>;
		expect(fields.type).toBe("swap");
		expect(fields.side).toBe("sell");
		// Should use token balance delta (100), NOT native SOL delta
		expect(fields.baseAmount).toBe(100);
	});

	it("extracts wallet from account keys (pubkey object format)", () => {
		const tx = {
			signature: "sig123",
			transaction: {
				message: {
					accountKeys: [{ pubkey: "walletABC" }],
				},
			},
			meta: {
				err: null,
				preTokenBalances: [
					{
						mint: BASE_MINT,
						owner: "walletABC",
						uiTokenAmount: { uiAmount: 200, amount: "200", decimals: 9 },
					},
					{
						mint: QUOTE_MINT,
						owner: "walletABC",
						uiTokenAmount: { uiAmount: 0, amount: "0", decimals: 6 },
					},
				],
				postTokenBalances: [
					{
						mint: BASE_MINT,
						owner: "walletABC",
						uiTokenAmount: { uiAmount: 100, amount: "100", decimals: 9 },
					},
					{
						mint: QUOTE_MINT,
						owner: "walletABC",
						uiTokenAmount: { uiAmount: 8000, amount: "8000", decimals: 6 },
					},
				],
			},
		};

		const event = parseTransaction(tx, pairMeta);
		expect(event).not.toBeNull();
		const fields = event?.fields as Record<string, unknown>;
		expect(fields.wallet).toBe("walletABC");
	});
});
