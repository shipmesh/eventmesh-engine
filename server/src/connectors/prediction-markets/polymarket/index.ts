import type { ConnectorDefinition } from "../../types";
export { PolymarketConnector } from "./connector";
export { connectorPrompt } from "./prompt";
export { polymarketValidator } from "./validator";
export {
	fetchPolymarketMarket,
	snapshotFromGammaMarket,
} from "./client";
import { PolymarketConnector } from "./connector";
import { connectorPrompt } from "./prompt";
import { polymarketValidator } from "./validator";

export const polymarketConnectorDefinition = {
	id: "polymarket",
	factory: () => new PolymarketConnector(),
	prompt: connectorPrompt,
	validator: polymarketValidator,
	config: {
		id: "polymarket",
		name: "Polymarket",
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
