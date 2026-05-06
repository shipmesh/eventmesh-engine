import type { ConnectorDefinition } from "../../types";
export { CoinDeskConnector } from "./connector";
export { connectorPrompt } from "./prompt";
import { CoinDeskConnector } from "./connector";
import { connectorPrompt } from "./prompt";

export const coindeskConnectorDefinition = {
	id: "coindesk",
	factory: () => new CoinDeskConnector(),
	prompt: connectorPrompt,
	config: {
		id: "coindesk",
		name: "CoinDesk",
		type: "polling",
		capabilities: [
			"crypto-news",
			"financial-news",
			"market-analysis",
			"regulatory-updates",
			"headlines",
		],
		schema: {
			title: "string",
			url: "string",
			published_at: "string",
			tags: "string",
		},
		filterParams: ["category", "asset"],
		eventTypes: null,
		status: "active",
	},
} satisfies ConnectorDefinition;
