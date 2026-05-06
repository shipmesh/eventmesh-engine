import { z } from "zod";
import type { ConnectorPrompt } from "../../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"General news aggregator (thenewsapi.com top headlines) — politics, business, tech, science, sports, entertainment, health, and world news. Polls every 5 minutes for fresh top stories. Best matched semantically against article snippet + title.",

	filterKeys: [
		{
			key: "locale",
			type: "string",
			description:
				'Two-letter country code for the news locale (e.g. "us", "gb", "ca", "au", "de", "fr"). Default is "us". Use the country whose news the user wants — "UK news" → "gb", "Canadian headlines" → "ca", etc.',
			example: "us",
		},
		{
			key: "source",
			type: "string",
			description:
				'Optional source domain filter (e.g. "cnn.com", "bbc.com", "nytimes.com"). Only set when the user names a specific outlet.',
			example: "cnn.com",
		},
		{
			key: "categories",
			type: "string",
			description:
				'Optional category filter — one of: "general", "politics", "business", "tech", "science", "entertainment", "sports", "health", "food", "travel". Set when the user explicitly scopes to a category.',
			example: "tech",
		},
	],

	matcherGuidance: [
		{
			type: "semantic",
			when: 'Topic-specific news ("AI startup funding", "election coverage", "climate policy"): use semantic matcher with config.query describing the topic. This is the default.',
		},
		{
			type: "state_change",
			when: 'All news without topic filtering ("any US headline", "everything from BBC"): use state_change with event_type "news_article".',
			eventType: "news_article",
		},
	],

	rules: [
		"Default to the semantic matcher — news intents are almost always topic-driven.",
		'Only set "categories" when the user explicitly mentions one (e.g. "tech news", "sports news"). Otherwise leave it out and rely on the semantic matcher.',
		'Set "locale" only when the user implies a country. Default is "us" — do not include it explicitly when "us" is already implied.',
		'Use state_change with event_type "news_article" only when the user wants ALL articles in the chosen locale/source (no topic).',
		"Do not invent source domains. Only set the source filter if the user names an outlet.",
	],

	examples: [
		{
			intent: "AI startup funding news",
			output: {
				filter: {},
				matcher: {
					type: "semantic",
					config: { query: "AI startup funding rounds and investments" },
				},
			},
		},
		{
			intent: "UK politics headlines",
			output: {
				filter: { locale: "gb", categories: "politics" },
				matcher: {
					type: "semantic",
					config: { query: "UK politics and government news" },
				},
			},
		},
		{
			intent: "all top US news",
			output: {
				filter: { locale: "us" },
				matcher: {
					type: "state_change",
					config: { event_type: "news_article" },
				},
			},
		},
		{
			intent: "climate change coverage",
			output: {
				filter: {},
				matcher: {
					type: "semantic",
					config: { query: "climate change policy and impact news" },
				},
			},
		},
		{
			intent: "tech news from CNN",
			output: {
				filter: { source: "cnn.com", categories: "tech" },
				matcher: {
					type: "semantic",
					config: { query: "technology industry news" },
				},
			},
		},
		{
			intent: "everything BBC publishes",
			output: {
				filter: { source: "bbc.com" },
				matcher: {
					type: "state_change",
					config: { event_type: "news_article" },
				},
			},
		},
	],

	filterSchema: z.object({
		locale: z.string().min(2).max(5).optional(),
		source: z.string().min(1).optional(),
		categories: z.string().min(1).optional(),
	}),
};
