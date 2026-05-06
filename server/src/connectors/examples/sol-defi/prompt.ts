import { z } from "zod";
import type { ConnectorPrompt } from "../../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"Solana DEX trading events — swaps, liquidity adds/removes, and price tracking on Orca Whirlpool and Raydium (AMM + CLMM). Requires token mint addresses. Automatically discovers pools via Orca and Raydium APIs.",

	filterKeys: [
		{
			key: "baseToken",
			type: "string",
			description:
				"Base token mint address (base58). This is the token whose price is being tracked. CASE-SENSITIVE.",
			example: '"So11111111111111111111111111111111111111112"',
			required: true,
		},
		{
			key: "quoteToken",
			type: "string",
			description:
				"Quote token mint address (base58). Price is expressed as quoteToken per baseToken. CASE-SENSITIVE.",
			example: '"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"',
			required: true,
		},
		{
			key: "eventTypes",
			type: "string[]",
			description:
				'Event types to track: "swap", "liquidity_add", "liquidity_remove". Default: ["swap"].',
			example: '["swap"]',
		},
	],

	matcherGuidance: [
		{
			type: "structured",
			when: 'Price threshold ("price drops below 80 USDC", "price above 150"): use structured matcher with conditions on "effectivePrice"',
		},
		{
			type: "structured",
			when: 'Trade size ("trade over 10k SOL", "large trades"): use structured matcher with conditions on "baseAmount" or "quoteAmount"',
		},
		{
			type: "structured",
			when: 'Liquidity threshold ("more than 10k USDC liquidity added"): use structured matcher with conditions on "quoteAmount" and "type"',
		},
		{
			type: "state_change",
			when: 'General monitoring ("track all swaps", "watch trading activity"): use state_change with event_type "swap"',
			eventType: "swap",
		},
	],

	rules: [
		'ALWAYS include "baseToken" and "quoteToken" with Solana token mint addresses (base58).',
		"Token mint addresses are CASE-SENSITIVE — copy exactly as provided.",
		"effectivePrice = quoteToken per baseToken (e.g., USDC per SOL).",
		'eventTypes defaults to ["swap"] if not specified by the user.',
		"Currently supports Orca Whirlpool and Raydium (AMM v4 + CLMM). More DEXes coming soon.",
		"Available structured fields: type, side, baseToken, quoteToken, baseAmount, quoteAmount, effectivePrice, wallet, dex.",
		'side is "buy" or "sell" for swaps, null for liquidity events.',
		"Common token mints: SOL = So11111111111111111111111111111111111111112, USDC = EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v, USDT = Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB.",
	],

	examples: [
		{
			intent:
				"Notify me of any trade over 10k SOL on SOL/USDC baseToken: So11111111111111111111111111111111111111112 quoteToken: EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
			output: {
				filter: {
					baseToken: "So11111111111111111111111111111111111111112",
					quoteToken: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
					eventTypes: ["swap"],
				},
				matcher: {
					type: "structured",
					config: {
						conditions: [{ type: "swap" }, { baseAmount: { $gte: 10000 } }],
					},
				},
			},
		},
		{
			intent:
				"Notify me when someone adds more than 10k USDC liquidity to SOL/USDC baseToken: So11111111111111111111111111111111111111112 quoteToken: EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
			output: {
				filter: {
					baseToken: "So11111111111111111111111111111111111111112",
					quoteToken: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
					eventTypes: ["liquidity_add"],
				},
				matcher: {
					type: "structured",
					config: {
						conditions: [
							{ type: "liquidity_add" },
							{ quoteAmount: { $gte: 10000 } },
						],
					},
				},
			},
		},
		{
			intent:
				"Notify me when SOL price drops below 80 USDC baseToken: So11111111111111111111111111111111111111112 quoteToken: EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
			output: {
				filter: {
					baseToken: "So11111111111111111111111111111111111111112",
					quoteToken: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
					eventTypes: ["swap"],
				},
				matcher: {
					type: "structured",
					config: {
						conditions: [{ type: "swap" }, { effectivePrice: { $lte: 80 } }],
					},
				},
			},
		},
	],

	filterSchema: z.object({
		baseToken: z.string().min(32).max(44),
		quoteToken: z.string().min(32).max(44),
		eventTypes: z
			.array(z.enum(["swap", "liquidity_add", "liquidity_remove"]))
			.optional(),
	}),
};
