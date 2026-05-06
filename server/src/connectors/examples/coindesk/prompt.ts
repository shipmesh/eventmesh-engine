import type { ConnectorPrompt } from "../../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"Crypto and financial news aggregator — articles from multiple sources (coindesk, cointelegraph, decrypt, theblock, etc.). Covers all crypto, finance, macro, regulation, DeFi, NFT, and market news topics.",

	filterKeys: [
		{
			key: "source",
			type: "string",
			description:
				"News source filter (e.g. coindesk, cointelegraph, decrypt, theblock)",
			example: "coindesk",
		},
	],

	matcherGuidance: [
		{
			type: "semantic",
			when: 'Topic-specific news ("bitcoin regulation news", "defi market updates"): use semantic matcher with config.query describing the topic',
		},
		{
			type: "state_change",
			when: 'All news without topic filtering ("all crypto news", "notify me of any news"): use state_change with event_type "news_article"',
			eventType: "news_article",
		},
	],

	rules: [
		"Use semantic matcher when the user wants news about a specific topic or theme.",
		"Use state_change when the user wants all news without topic filtering.",
		"The source filter is optional — omit it to get news from all sources.",
		"Valid sources include: coindesk, cointelegraph, decrypt, theblock, and others. When a user mentions a source by name, use it as the source filter.",
		"Any crypto, financial, or technology news topic is valid — do NOT reject broad topics like security, airdrops, mining, or market events.",
	],

	examples: [
		{
			intent: "bitcoin regulation news",
			output: {
				filter: {},
				matcher: {
					type: "semantic",
					config: {
						query: "bitcoin regulation and policy news",
					},
				},
			},
		},
		{
			intent: "all crypto news",
			output: {
				filter: {},
				matcher: {
					type: "state_change",
					config: { event_type: "news_article" },
				},
			},
		},
		{
			intent: "coindesk articles about ethereum",
			output: {
				filter: { source: "coindesk" },
				matcher: {
					type: "semantic",
					config: {
						query: "ethereum news and updates",
					},
				},
			},
		},
		{
			intent: "cointelegraph news on solana",
			output: {
				filter: { source: "cointelegraph" },
				matcher: {
					type: "semantic",
					config: {
						query: "solana news and developments",
					},
				},
			},
		},
		{
			intent: "everything published by theblock",
			output: {
				filter: { source: "theblock" },
				matcher: {
					type: "state_change",
					config: { event_type: "news_article" },
				},
			},
		},
		{
			intent: "DeFi protocol exploits and vulnerabilities",
			output: {
				filter: {},
				matcher: {
					type: "semantic",
					config: {
						query: "DeFi protocol exploits and security vulnerabilities",
					},
				},
			},
		},
	],
};
