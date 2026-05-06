import { z } from "zod";
import type { ConnectorPrompt } from "../../types";

export const polymarketFilterSchema = z.object({
	market_id: z.string().regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/),
	window_seconds: z.number().int().min(60).max(3600).optional(),
});

export const connectorPrompt: ConnectorPrompt = {
	description:
		"Polymarket binary prediction markets — track price changes, 24h volume changes, and market resolution for a specific market by slug.",

	filterKeys: [
		{
			key: "market_id",
			type: "string",
			description:
				"The Polymarket market slug (provided by the user). Lowercase letters, digits, and hyphens only — never the numeric ID.",
			example: "will-bitcoin-hit-150k-by-2025",
			required: true,
		},
		{
			key: "window_seconds",
			type: "number",
			description:
				"Time window for delta computation, in seconds (60–3600). REQUIRED for price/volume change subscriptions; OMIT for resolution subscriptions.",
			example: "3600",
		},
	],

	matcherGuidance: [
		{
			type: "structured",
			when: 'Price or 24h-volume threshold over a time window ("price changes >5% in 20 minutes", "volume change >10% within 1 hour"): use structured matcher with conditions on priceChangePctAbs / volumeChangePctAbs and set window_seconds in the filter to the requested window.',
		},
		{
			type: "state_change",
			when: 'Market resolution ("market <slug> is resolved on polymarket"): use state_change with event_type "market_resolved" and OMIT window_seconds from the filter.',
			eventType: "market_resolved",
		},
	],

	rules: [
		"market_id is REQUIRED. Use exactly the slug the user provides verbatim — never substitute the numeric market ID.",
		"For price/volume threshold subscriptions, include window_seconds in the filter (60..3600).",
		"For resolution subscriptions, OMIT window_seconds entirely.",
		'Use priceChangePctAbs/volumeChangePctAbs (always positive) when the user says "more than X%" or "above X%". Use priceChangePct/volumeChangePct only if the user explicitly asks for direction (e.g. "drops by", "increases by").',
		"Threshold values are in percent (e.g. 5 means 5%, not 0.05).",
	],

	examples: [
		{
			intent:
				"Volume change >10% within 1 hour polymarket - will-bitcoin-hit-150k-by-2025",
			output: {
				filter: {
					market_id: "will-bitcoin-hit-150k-by-2025",
					window_seconds: 3600,
				},
				matcher: {
					type: "structured",
					config: {
						conditions: [{ volumeChangePctAbs: { $gt: 10 } }],
					},
				},
			},
		},
		{
			intent:
				"Price changes >5% in 20 minutes for polymarket will-bitcoin-hit-150k-by-2025",
			output: {
				filter: {
					market_id: "will-bitcoin-hit-150k-by-2025",
					window_seconds: 1200,
				},
				matcher: {
					type: "structured",
					config: {
						conditions: [{ priceChangePctAbs: { $gt: 5 } }],
					},
				},
			},
		},
		{
			intent: "Market will-bitcoin-hit-150k-by-2025 is resolved on polymarket",
			output: {
				filter: { market_id: "will-bitcoin-hit-150k-by-2025" },
				matcher: {
					type: "state_change",
					config: { event_type: "market_resolved" },
				},
			},
		},
	],

	filterSchema: polymarketFilterSchema,
};
