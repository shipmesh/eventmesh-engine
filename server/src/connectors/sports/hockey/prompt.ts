import { z } from "zod";
import type { ConnectorPrompt } from "../../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"Hockey live scores and game tracking — NHL. Goal alerts, score thresholds, period transitions, final notifications.",

	filterKeys: [
		{
			key: "team",
			type: "string",
			description:
				'Team name — will be resolved to team ID via fuzzy matching. Preserve the EXACT team reference (e.g. "Maple Leafs", "Boston Bruins", "Tampa Bay"). Pass it verbatim.',
			example: "Maple Leafs",
		},
		{
			key: "league",
			type: "string",
			description:
				'League filter. Supported slug: nhl. Friendly name accepted: "NHL".',
			example: "NHL",
		},
	],

	matcherGuidance: [
		{
			type: "state_change",
			when: 'Generic game tracking ("Bruins game updates"): use state_change with event_type "score_update"',
			eventType: "score_update",
		},
		{
			type: "state_change",
			when: 'Game start / puck drop: use state_change with event_type "game_start"',
			eventType: "game_start",
		},
		{
			type: "state_change",
			when: 'Period transitions ("end of period", "between periods"): use state_change with event_type "period_end"',
			eventType: "period_end",
		},
		{
			type: "state_change",
			when: 'Final score / game ends: use state_change with event_type "game_end"',
			eventType: "game_end",
		},
		{
			type: "structured",
			when: 'Goal scored BY a team ("notify when Bruins score"): use structured matcher with { _teamGoalDelta: { $gte: 1 } }.',
		},
		{
			type: "structured",
			when: 'Goal scored AGAINST a team ("notify when Rangers concede"): use structured with { _opponentGoalDelta: { $gte: 1 } }.',
		},
		{
			type: "structured",
			when: "Deficit / losing-by conditions: use structured with { _teamDeficit: { $gt: N } }. Positive when the team is losing.",
		},
		{
			type: "structured",
			when: "Total goals or score difference between sides: use structured with totalGoals or scoreDiff plus a team filter.",
		},
	],

	rules: [
		'When tracking a specific team, ALWAYS include a "team" filter with the team name verbatim.',
		"Use abstract underscore-prefixed fields for team-relative conditions: _teamScore, _opponentScore, _teamDeficit, _teamGoalDelta, _opponentGoalDelta.",
		"_teamDeficit is positive when the tracked team is losing, negative when winning.",
		"Available structured fields: _teamScore, _opponentScore, _teamDeficit, _teamGoalDelta, _opponentGoalDelta, scoreDiff, totalGoals.",
		'For league-wide subscriptions ("end of every NHL period") use the "league" filter alone, no team.',
	],

	examples: [
		{
			intent: "Bruins game updates",
			output: {
				filter: { team: "Bruins" },
				matcher: {
					type: "state_change",
					config: { event_type: "score_update" },
				},
			},
		},
		{
			intent: "notify when Maple Leafs score",
			output: {
				filter: { team: "Maple Leafs" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _teamGoalDelta: { $gte: 1 } }] },
				},
			},
		},
		{
			intent: "notify when Rangers concede a goal",
			output: {
				filter: { team: "Rangers" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _opponentGoalDelta: { $gte: 1 } }] },
				},
			},
		},
		{
			intent: "Oilers losing by 2+",
			output: {
				filter: { team: "Oilers" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _teamDeficit: { $gte: 2 } }] },
				},
			},
		},
		{
			intent: "end of period in every NHL game",
			output: {
				filter: { league: "NHL" },
				matcher: {
					type: "state_change",
					config: { event_type: "period_end" },
				},
			},
		},
		{
			intent: "notify when Lightning game ends",
			output: {
				filter: { team: "Lightning" },
				matcher: {
					type: "state_change",
					config: { event_type: "game_end" },
				},
			},
		},
		{
			intent: "Penguins puck drop",
			output: {
				filter: { team: "Penguins" },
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
