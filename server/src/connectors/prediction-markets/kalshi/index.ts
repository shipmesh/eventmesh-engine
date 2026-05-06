import type { ConnectorDefinition } from "../../types";
export { KalshiConnector } from "./connector";
export { connectorPrompt } from "./prompt";
export { kalshiValidator } from "./validator";
export { fetchKalshiMarket, snapshotFromKalshiMarket } from "./client";
import { KalshiConnector } from "./connector";
import { connectorPrompt } from "./prompt";
import { kalshiValidator } from "./validator";

export const kalshiConnectorDefinition = {
	id: "kalshi",
	factory: () => new KalshiConnector(),
	prompt: connectorPrompt,
	validator: kalshiValidator,
	config: {
		id: "kalshi",
		name: "Kalshi",
		type: "polling",
		capabilities: [
			"prediction-markets",
			"price-alerts",
			"volume-alerts",
			"market-resolution",
			"binary-markets",
		],
		schema: {
			market_id: "string",
			window_seconds: "number",
			currentPrice: "number",
			currentVolume24h: "number",
			priceChangePct: "number",
			volumeChangePct: "number",
			priceChangePctAbs: "number",
			volumeChangePctAbs: "number",
			outcome: "string",
		},
		filterParams: ["market_id", "window_seconds"],
		eventTypes: ["window_update", "market_resolved"],
		status: "active",
	},
} satisfies ConnectorDefinition;
