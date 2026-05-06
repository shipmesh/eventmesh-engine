import type { ConnectorDefinition } from "../../types";
export { SoccerConnector } from "./connector";
export { soccerNormalizer } from "./normalizer";
export { connectorPrompt } from "./prompt";
import { SoccerConnector } from "./connector";
import { soccerNormalizer } from "./normalizer";
import { connectorPrompt } from "./prompt";

export const soccerConnectorDefinition = {
	id: "soccer",
	factory: () => new SoccerConnector(),
	normalizer: soccerNormalizer,
	prompt: connectorPrompt,
	config: {
		id: "soccer",
		name: "Soccer",
		type: "polling",
		capabilities: [
			"soccer-scores",
			"live-matches",
			"premier-league",
			"la-liga",
			"serie-a",
			"ligue-1",
			"mls",
			"champions-league",
			"world-cup",
			"goal-alerts",
			"score-tracking",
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
			scoreDiff: "number",
			totalGoals: "number",
			league: "string",
		},
		filterParams: ["teamIds", "league"],
		eventTypes: ["score_update", "goal", "game_start", "game_end", "halftime"],
		status: "active",
	},
} satisfies ConnectorDefinition;
