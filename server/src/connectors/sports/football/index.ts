import type { ConnectorDefinition } from "../../types";
export { FootballConnector } from "./connector";
export { footballNormalizer } from "./normalizer";
export { connectorPrompt } from "./prompt";
import { FootballConnector } from "./connector";
import { footballNormalizer } from "./normalizer";
import { connectorPrompt } from "./prompt";

export const footballConnectorDefinition = {
	id: "football",
	factory: () => new FootballConnector(),
	normalizer: footballNormalizer,
	prompt: connectorPrompt,
	config: {
		id: "football",
		name: "Football",
		type: "polling",
		capabilities: [
			"football-scores",
			"live-games",
			"nfl",
			"game-alerts",
			"score-tracking",
			"touchdown-alerts",
		],
		schema: {
			homeTeamId: "string",
			awayTeamId: "string",
			homeTeamName: "string",
			awayTeamName: "string",
			homeScore: "number",
			awayScore: "number",
			homeScoreDelta: "number",
			awayScoreDelta: "number",
			status: "string",
			state: "string",
			period: "number",
			scoreDiff: "number",
			totalPoints: "number",
			league: "string",
		},
		filterParams: ["teamIds", "league"],
		eventTypes: [
			"score_update",
			"score_change",
			"game_start",
			"game_end",
			"halftime",
			"quarter_end",
		],
		status: "active",
	},
} satisfies ConnectorDefinition;
