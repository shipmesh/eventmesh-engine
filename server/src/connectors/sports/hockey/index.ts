import type { ConnectorDefinition } from "../../types";
export { HockeyConnector } from "./connector";
export { hockeyNormalizer } from "./normalizer";
export { connectorPrompt } from "./prompt";
import { HockeyConnector } from "./connector";
import { hockeyNormalizer } from "./normalizer";
import { connectorPrompt } from "./prompt";

export const hockeyConnectorDefinition = {
	id: "hockey",
	factory: () => new HockeyConnector(),
	normalizer: hockeyNormalizer,
	prompt: connectorPrompt,
	config: {
		id: "hockey",
		name: "Hockey",
		type: "polling",
		capabilities: [
			"hockey-scores",
			"live-games",
			"nhl",
			"game-alerts",
			"score-tracking",
			"goal-alerts",
		],
		schema: {
			homeTeamId: "string",
			awayTeamId: "string",
			homeTeamName: "string",
			awayTeamName: "string",
			homeScore: "number",
			awayScore: "number",
			homeGoalDelta: "number",
			awayGoalDelta: "number",
			status: "string",
			state: "string",
			period: "number",
			scoreDiff: "number",
			totalGoals: "number",
			league: "string",
		},
		filterParams: ["teamIds", "league"],
		eventTypes: [
			"score_update",
			"goal",
			"game_start",
			"game_end",
			"period_end",
		],
		status: "active",
	},
} satisfies ConnectorDefinition;
