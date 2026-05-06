import { z } from "zod";
import type { ConnectorPrompt } from "../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"DeFi protocol Total Value Locked (TVL) tracking via DefiLlama — TVL thresholds, percentage moves over 1h / 1d / 7d, monitoring of any DeFi protocol (DEXes, lending, liquid staking, CEX-attested reserves, etc.).",

	filterKeys: [
		{
			key: "protocol",
			type: "string",
			description:
				"Protocol name as written by the user — will be resolved to the canonical DefiLlama slug via fuzzy matching against the live protocol list. CRITICAL: preserve the EXACT name from the intent (e.g. 'Lido', 'AAVE V3', 'Binance CEX', 'Uniswap V3'). Do NOT normalize, abbreviate, or translate to a slug — the resolver does that.",
			example: "Lido",
			required: true,
		},
	],

	matcherGuidance: [
		{
			type: "structured",
			when: 'TVL threshold ("Lido TVL above 30B", "Aave below 10B"): use structured matcher with conditions on "tvl"',
		},
		{
			type: "structured",
			when: 'Short-term move ("Lido drops 5% in an hour", "Curve TVL up 2% in last hour"): use structured matcher on "change1h"',
		},
		{
			type: "structured",
			when: 'Daily move ("Aave 24h TVL change > 10%"): use structured matcher on "change1d"',
		},
		{
			type: "structured",
			when: 'Weekly move ("Uniswap V3 TVL down 15% over 7 days"): use structured matcher on "change7d"',
		},
		{
			type: "structured",
			when: 'Either-direction move ("Lido moves more than 5% in a day"): use $or with positive and negative thresholds on the same change field.',
		},
		{
			type: "state_change",
			when: 'General TVL monitoring ("track Lido TVL", "follow Aave"): use state_change with event_type "tvl_update"',
			eventType: "tvl_update",
		},
	],

	rules: [
		'ALWAYS include a "protocol" filter — it is required.',
		"Pass the protocol name verbatim from the user intent — the resolver handles fuzzy matching against DefiLlama's live list (~3000 protocols).",
		"Available structured fields: tvl, change1h, change1d, change7d, change1hAbs, change1dAbs, change7dAbs.",
		"change_* fields are percentages (e.g. -5.2 means -5.2%). Use *Abs variants when matching either-direction moves with a single threshold.",
		"For mutually-exclusive thresholds (e.g. 'up 5% or down 5%'), use $or rather than separate AND conditions.",
	],

	examples: [
		{
			intent: "Lido TVL above 30 billion",
			output: {
				filter: { protocol: "Lido" },
				matcher: {
					type: "structured",
					config: { conditions: [{ tvl: { $gt: 30000000000 } }] },
				},
			},
		},
		{
			intent: "track Aave V3",
			output: {
				filter: { protocol: "AAVE V3" },
				matcher: {
					type: "state_change",
					config: { event_type: "tvl_update" },
				},
			},
		},
		{
			intent: "Uniswap drops more than 5% in a day",
			output: {
				filter: { protocol: "Uniswap" },
				matcher: {
					type: "structured",
					config: { conditions: [{ change1d: { $lt: -5 } }] },
				},
			},
		},
		{
			intent: "Curve moves more than 3% in an hour",
			output: {
				filter: { protocol: "Curve" },
				matcher: {
					type: "structured",
					config: { conditions: [{ change1hAbs: { $gt: 3 } }] },
				},
			},
		},
		{
			intent: "Binance CEX reserves drop 10% in a week",
			output: {
				filter: { protocol: "Binance CEX" },
				matcher: {
					type: "structured",
					config: { conditions: [{ change7d: { $lt: -10 } }] },
				},
			},
		},
	],

	filterSchema: z.object({
		protocol: z.string().min(1),
	}),
};
