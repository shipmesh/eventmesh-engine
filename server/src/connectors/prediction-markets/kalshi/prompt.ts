import { z } from "zod";
import type { ConnectorPrompt } from "../../types";

export const kalshiFilterSchema = z.object({
	market_id: z.string().regex(/^[A-Z0-9_-]+$/),
	window_seconds: z.number().int().min(60).max(3600).optional(),
});

export const connectorPrompt: ConnectorPrompt = {
	description:
		"Kalshi binary event-contract markets — track YES price changes, 24h volume changes, and market resolution for a specific market by ticker.",

	filterKeys: [
		{
			key: "market_id",
			type: "string",
			description:
				"The Kalshi market ticker (provided by the user). Use it verbatim — uppercase letters, digits, dashes, and underscores only.",
			example: "PRES-2024-DJT",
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
			when: "Price or 24h-volume threshold over a time window: use structured matcher with conditions on priceChangePctAbs / volumeChangePctAbs and set window_seconds in the filter to the requested window.",
		},
		{
			type: "state_change",
			when: 'Market resolution / settlement: use state_change with event_type "market_resolved" and OMIT window_seconds from the filter.',
			eventType: "market_resolved",
		},
	],

	rules: [
		"market_id is REQUIRED. Use the ticker the user provides verbatim.",
		"For price/volume threshold subscriptions, include window_seconds in the filter (60..3600).",
		"For resolution subscriptions, OMIT window_seconds entirely.",
		'Use priceChangePctAbs/volumeChangePctAbs (always positive) when the user says "more than X%" or "above X%". Use signed priceChangePct/volumeChangePct only if the user explicitly asks for direction.',
		"Threshold values are in percent (e.g. 5 means 5%, not 0.05).",
	],

	examples: [
		{
			intent: "Volume change >10% within 1 hour kalshi - PRES-2024-DJT",
			output: {
				filter: { market_id: "PRES-2024-DJT", window_seconds: 3600 },
				matcher: {
					type: "structured",
					config: {
						conditions: [{ volumeChangePctAbs: { $gt: 10 } }],
					},
				},
			},
		},
		{
			intent: "Price changes >5% in 20 minutes kalshi - PRES-2024-DJT",
			output: {
				filter: { market_id: "PRES-2024-DJT", window_seconds: 1200 },
				matcher: {
					type: "structured",
					config: {
						conditions: [{ priceChangePctAbs: { $gt: 5 } }],
					},
				},
			},
		},
		{
			intent: "kalshi PRES-2024-DJT is resolved",
			output: {
				filter: { market_id: "PRES-2024-DJT" },
				matcher: {
					type: "state_change",
					config: { event_type: "market_resolved" },
				},
			},
		},
	],

	filterSchema: kalshiFilterSchema,
};
