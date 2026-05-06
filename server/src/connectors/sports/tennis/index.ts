import type { ConnectorDefinition } from "../../types";
export { TennisConnector } from "./connector";
export { tennisNormalizer } from "./normalizer";
export { connectorPrompt } from "./prompt";
import { TennisConnector } from "./connector";
import { tennisNormalizer } from "./normalizer";
import { connectorPrompt } from "./prompt";

export const tennisConnectorDefinition = {
	id: "tennis",
	factory: () => new TennisConnector(),
	normalizer: tennisNormalizer,
	prompt: connectorPrompt,
	config: {
		id: "tennis",
		name: "Tennis",
		type: "polling",
		capabilities: [
			"tennis-scores",
			"live-matches",
			"atp",
			"wta",
			"grand-slam",
			"wimbledon",
			"us-open",
			"australian-open",
			"roland-garros",
			"set-alerts",
			"score-tracking",
		],
		schema: {
			homePlayerId: "string",
			awayPlayerId: "string",
			homePlayerName: "string",
			awayPlayerName: "string",
			homeSetsWon: "number",
			awaySetsWon: "number",
			homeGamesInSet: "number",
			awayGamesInSet: "number",
			homeSetDelta: "number",
			awaySetDelta: "number",
			currentSet: "number",
			status: "string",
			state: "string",
			scoreDiff: "number",
			homeDeficit: "number",
			awayDeficit: "number",
			tournament: "string",
			league: "string",
		},
		filterParams: ["playerIds", "league", "tournament"],
		eventTypes: ["score_update", "set_won", "match_start", "match_end"],
		status: "active",
	},
} satisfies ConnectorDefinition;
