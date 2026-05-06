import type { ConnectorDefinition } from "../../types";
export { NewsConnector } from "./connector";
export { connectorPrompt } from "./prompt";
import { NewsConnector } from "./connector";
import { connectorPrompt } from "./prompt";

export const newsConnectorDefinition = {
	id: "news",
	factory: () => new NewsConnector(),
	prompt: connectorPrompt,
	config: {
		id: "news",
		name: "News",
		type: "polling",
		capabilities: [
			"news",
			"headlines",
			"world-news",
			"politics",
			"business-news",
			"tech-news",
			"sports-news",
			"general-news",
		],
		schema: {
			title: "string",
			snippet: "string",
			url: "string",
			source: "string",
			locale: "string",
			language: "string",
			categories: "string",
			published_at: "string",
		},
		filterParams: ["locale", "source", "categories"],
		eventTypes: ["news_article"],
		status: "active",
	},
} satisfies ConnectorDefinition;
