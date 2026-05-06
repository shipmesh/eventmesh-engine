import { z } from "zod";
import type { ConnectorPrompt } from "../../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"Basketball live scores and game tracking — NBA. Score thresholds, game updates, halftime/final notifications, deficit/lead tracking.",

	filterKeys: [
		{
			key: "team",
			type: "string",
			description:
				'Team name — will be resolved to team ID via fuzzy matching. Preserve the EXACT team reference from the user intent (e.g. "Lakers", "Boston Celtics", "GSW"). Pass it verbatim.',
			example: "Lakers",
		},
		{
			key: "league",
			type: "string",
			description:
				'League filter. Supported slug: nba. Friendly name accepted: "NBA".',
			example: "NBA",
		},
	],

	matcherGuidance: [
		{
			type: "state_change",
			when: 'All score updates / generic game tracking ("Lakers game updates"): use state_change with event_type "score_update"',
			eventType: "score_update",
		},
		{
			type: "state_change",
			when: 'Game start ("notify when Warriors tip off"): use state_change with event_type "game_start"',
			eventType: "game_start",
		},
		{
			type: "state_change",
			when: 'Halftime ("halftime of every NBA game"): use state_change with event_type "halftime"',
			eventType: "halftime",
		},
		{
			type: "state_change",
			when: 'Final score / game ends ("notify when Celtics game ends"): use state_change with event_type "game_end"',
			eventType: "game_end",
		},
		{
			type: "structured",
			when: 'Score threshold conditions ("Lakers score > 100", "Lakers losing by 10+"): use structured matcher with abstract fields _teamScore, _opponentScore, or _teamDeficit. _teamDeficit is positive when the team is losing.',
		},
		{
			type: "structured",
			when: "Total points / score difference between sides: use structured with totalPoints or scoreDiff plus a team filter to scope the match.",
		},
	],

	rules: [
		'When tracking a specific team, ALWAYS include a "team" filter with the team name verbatim.',
		'Preserve qualifiers ("LA Lakers" vs "LA Clippers"). Do NOT simplify.',
		"Use abstract underscore-prefixed fields for team-relative conditions: _teamScore, _opponentScore, _teamDeficit, _teamScoreDelta, _opponentScoreDelta.",
		"_teamDeficit is positive when the tracked team is losing, negative when winning.",
		"Available structured fields: _teamScore, _opponentScore, _teamDeficit, _teamScoreDelta, _opponentScoreDelta, scoreDiff, totalPoints.",
		'For league-wide subscriptions ("halftime of every NBA game") use the "league" filter alone, no team.',
	],

	examples: [
		{
			intent: "notify when Lakers score > 100",
			output: {
				filter: { team: "Lakers" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _teamScore: { $gt: 100 } }] },
				},
			},
		},
		{
			intent: "Lakers game updates",
			output: {
				filter: { team: "Lakers" },
				matcher: {
					type: "state_change",
					config: { event_type: "score_update" },
				},
			},
		},
		{
			intent: "halftime of every NBA game",
			output: {
				filter: { league: "NBA" },
				matcher: {
					type: "state_change",
					config: { event_type: "halftime" },
				},
			},
		},
		{
			intent: "Celtics losing by 10+",
			output: {
				filter: { team: "Celtics" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _teamDeficit: { $gte: 10 } }] },
				},
			},
		},
		{
			intent: "notify when Warriors game ends",
			output: {
				filter: { team: "Warriors" },
				matcher: {
					type: "state_change",
					config: { event_type: "game_end" },
				},
			},
		},
		{
			intent: "Heat next game starts",
			output: {
				filter: { team: "Heat" },
				matcher: {
					type: "state_change",
					config: { event_type: "game_start" },
				},
			},
		},
	],

	filterSchema: z
		.object({
			team: z.string().min(1).optional(),
			league: z.string().min(1).optional(),
		})
		.refine((data) => data.team || data.league, {
			message: "At least one of 'team' or 'league' is required",
		}),
};
