import type { ConnectorDefinition } from "../../types";
export { BasketballConnector } from "./connector";
export { basketballNormalizer } from "./normalizer";
export { connectorPrompt } from "./prompt";
import { BasketballConnector } from "./connector";
import { basketballNormalizer } from "./normalizer";
import { connectorPrompt } from "./prompt";

export const basketballConnectorDefinition = {
	id: "basketball",
	factory: () => new BasketballConnector(),
	normalizer: basketballNormalizer,
	prompt: connectorPrompt,
	config: {
		id: "basketball",
		name: "Basketball",
		type: "polling",
		capabilities: [
			"basketball-scores",
			"live-games",
			"nba",
			"game-alerts",
			"score-tracking",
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
		eventTypes: ["score_update", "game_start", "game_end", "halftime"],
		status: "active",
	},
} satisfies ConnectorDefinition;
