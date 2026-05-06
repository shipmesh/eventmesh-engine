import { z } from "zod";
import type { ConnectorPrompt } from "../../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"Cryptocurrency price monitoring — thresholds, percentage moves, price tracking for any crypto token.",

	filterKeys: [
		{
			key: "symbol",
			type: "string",
			description: "Cryptocurrency ticker symbol",
			example: "BTC",
			required: true,
		},
	],

	matcherGuidance: [
		{
			type: "structured",
			when: 'Price threshold ("BTC above 100k", "ETH below 2000"): use structured matcher with conditions on "price"',
		},
		{
			type: "structured",
			when: 'Percentage move ("BTC moves more than 5%", "ETH drops 10%"): use structured matcher with conditions on "changePct24h"',
		},
		{
			type: "structured",
			when: 'Volume threshold ("BTC volume above 50B"): use structured matcher with conditions on "volume24h"',
		},
		{
			type: "structured",
			when: 'Market cap threshold ("ETH market cap above 500B"): use structured matcher with conditions on "mktcap"',
		},
		{
			type: "structured",
			when: 'Daily range ("BTC high above 110k", "ETH low below 1800"): use structured matcher with conditions on "high24h" or "low24h"',
		},
		{
			type: "state_change",
			when: 'General monitoring ("track bitcoin price", "follow ETH"): use state_change with event_type "price_update"',
			eventType: "price_update",
		},
		{
			type: "structured",
			when: 'Price breakout or either-direction moves ("BTC > 80k or < 60k", "ETH swings 10%"): use $or to match either condition. Example: { "$or": [{ "price": { "$gt": 80000 } }, { "price": { "$lt": 60000 } }] }',
		},
	],

	rules: [
		'ALWAYS include a "symbol" filter with the cryptocurrency ticker (e.g. {symbol: "BTC"}).',
		"Use uppercase ticker symbols (BTC, ETH, SOL, etc.).",
		"Available structured fields: price, change24h, changePct24h, high24h, low24h, volume24h, mktcap, supply.",
		'When the intent specifies two alternative thresholds ("above X or below Y", "moves more than N% up or down"), use $or in conditions. Format: { "$or": [{ "price": { "$gt": X } }, { "price": { "$lt": Y } }] }. Do NOT use separate AND conditions for mutually exclusive ranges — AND requires all conditions to match simultaneously, which is impossible for opposite directions.',
	],

	examples: [
		{
			intent: "btc above 100k",
			output: {
				filter: { symbol: "BTC" },
				matcher: {
					type: "structured",
					config: {
						conditions: [{ price: { $gt: 100000 } }],
					},
				},
			},
		},
		{
			intent: "track ethereum price",
			output: {
				filter: { symbol: "ETH" },
				matcher: {
					type: "state_change",
					config: { event_type: "price_update" },
				},
			},
		},
		{
			intent: "bitcoin moves more than 5%",
			output: {
				filter: { symbol: "BTC" },
				matcher: {
					type: "structured",
					config: {
						conditions: [
							{
								$or: [
									{ changePct24h: { $gt: 5 } },
									{ changePct24h: { $lt: -5 } },
								],
							},
						],
					},
				},
			},
		},
		{
			intent: "BTC 24h volume exceeds 50 billion",
			output: {
				filter: { symbol: "BTC" },
				matcher: {
					type: "structured",
					config: {
						conditions: [{ volume24h: { $gt: 50000000000 } }],
					},
				},
			},
		},
		{
			intent: "ETH market cap drops below 300 billion",
			output: {
				filter: { symbol: "ETH" },
				matcher: {
					type: "structured",
					config: {
						conditions: [{ mktcap: { $lt: 300000000000 } }],
					},
				},
			},
		},
		{
			intent: "BTC above 80000 or below 60000",
			output: {
				filter: { symbol: "BTC" },
				matcher: {
					type: "structured",
					config: {
						conditions: [
							{
								$or: [{ price: { $gt: 80000 } }, { price: { $lt: 60000 } }],
							},
						],
					},
				},
			},
		},
	],

	filterSchema: z.object({
		symbol: z.string().min(1),
	}),
};
