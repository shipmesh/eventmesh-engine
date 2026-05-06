import type { ConnectorDefinition } from "../../types";
export { BaseballConnector } from "./connector";
export { baseballNormalizer } from "./normalizer";
export { connectorPrompt } from "./prompt";
import { BaseballConnector } from "./connector";
import { baseballNormalizer } from "./normalizer";
import { connectorPrompt } from "./prompt";

export const baseballConnectorDefinition = {
	id: "baseball",
	factory: () => new BaseballConnector(),
	normalizer: baseballNormalizer,
	prompt: connectorPrompt,
	config: {
		id: "baseball",
		name: "Baseball",
		type: "polling",
		capabilities: [
			"baseball-scores",
			"live-games",
			"mlb",
			"game-alerts",
			"score-tracking",
			"run-alerts",
		],
		schema: {
			homeTeamId: "string",
			awayTeamId: "string",
			homeTeamName: "string",
			awayTeamName: "string",
			homeScore: "number",
			awayScore: "number",
			homeRunDelta: "number",
			awayRunDelta: "number",
			status: "string",
			state: "string",
			period: "number",
			inning: "string",
			scoreDiff: "number",
			totalRuns: "number",
			league: "string",
		},
		filterParams: ["teamIds", "league"],
		eventTypes: [
			"score_update",
			"run_scored",
			"game_start",
			"game_end",
			"inning_change",
		],
		status: "active",
	},
} satisfies ConnectorDefinition;
