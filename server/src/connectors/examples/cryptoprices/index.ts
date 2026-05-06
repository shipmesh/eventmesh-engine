import type { ConnectorDefinition } from "../../types";
export { CryptoPricesConnector } from "./connector";
export { connectorPrompt } from "./prompt";
import { CryptoPricesConnector } from "./connector";
import { connectorPrompt } from "./prompt";

export const cryptoPricesConnectorDefinition = {
	id: "cryptoprices",
	factory: () => new CryptoPricesConnector(),
	prompt: connectorPrompt,
	config: {
		id: "cryptoprices",
		name: "Crypto Prices",
		type: "polling",
		capabilities: [
			"crypto-prices",
			"price-thresholds",
			"price-alerts",
			"percentage-moves",
			"token-tracking",
		],
		schema: {
			symbol: "string",
			price: "number",
			change24h: "number",
			changePct24h: "number",
			high24h: "number",
			low24h: "number",
			volume24h: "number",
			mktcap: "number",
		},
		filterParams: ["symbol"],
		eventTypes: ["price_update"],
		status: "active",
	},
} satisfies ConnectorDefinition;
