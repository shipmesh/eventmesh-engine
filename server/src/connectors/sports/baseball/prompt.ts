import { z } from "zod";
import type { ConnectorPrompt } from "../../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"Baseball live scores and game tracking — MLB. Run alerts, inning transitions, score thresholds, final notifications.",

	filterKeys: [
		{
			key: "team",
			type: "string",
			description:
				'Team name — will be resolved to team ID via fuzzy matching. Preserve the EXACT team reference (e.g. "Yankees", "Boston Red Sox", "Dodgers"). Pass it verbatim.',
			example: "Yankees",
		},
		{
			key: "league",
			type: "string",
			description:
				'League filter. Supported slug: mlb. Friendly name accepted: "MLB".',
			example: "MLB",
		},
	],

	matcherGuidance: [
		{
			type: "state_change",
			when: 'Generic game tracking ("Yankees game updates"): use state_change with event_type "score_update"',
			eventType: "score_update",
		},
		{
			type: "state_change",
			when: 'Game start / first pitch: use state_change with event_type "game_start"',
			eventType: "game_start",
		},
		{
			type: "state_change",
			when: 'Inning transitions ("top of the 9th", "between innings"): use state_change with event_type "inning_change"',
			eventType: "inning_change",
		},
		{
			type: "state_change",
			when: 'Final score / game ends: use state_change with event_type "game_end"',
			eventType: "game_end",
		},
		{
			type: "state_change",
			when: 'Any run scored ("notify when Yankees score"): use state_change with event_type "run_scored"',
			eventType: "run_scored",
		},
		{
			type: "structured",
			when: "Run scored BY a team via structured matcher: { _teamRunDelta: { $gte: 1 } }.",
		},
		{
			type: "structured",
			when: "Run scored AGAINST a team: { _opponentRunDelta: { $gte: 1 } }.",
		},
		{
			type: "structured",
			when: 'Big inning ("Dodgers score 3+ in an inning"): use structured with { _teamRunDelta: { $gte: 3 } }.',
		},
		{
			type: "structured",
			when: "Deficit / losing-by conditions: use structured with { _teamDeficit: { $gt: N } }.",
		},
		{
			type: "structured",
			when: "Total runs or score difference: use structured with totalRuns or scoreDiff plus a team filter.",
		},
	],

	rules: [
		'When tracking a specific team, ALWAYS include a "team" filter with the team name verbatim.',
		"Use abstract underscore-prefixed fields for team-relative conditions: _teamScore, _opponentScore, _teamDeficit, _teamRunDelta, _opponentRunDelta.",
		"_teamDeficit is positive when the tracked team is losing, negative when winning.",
		"Available structured fields: _teamScore, _opponentScore, _teamDeficit, _teamRunDelta, _opponentRunDelta, scoreDiff, totalRuns.",
		'For league-wide subscriptions ("any MLB game ending") use the "league" filter alone, no team.',
	],

	examples: [
		{
			intent: "Yankees game updates",
			output: {
				filter: { team: "Yankees" },
				matcher: {
					type: "state_change",
					config: { event_type: "score_update" },
				},
			},
		},
		{
			intent: "notify when Dodgers score a run",
			output: {
				filter: { team: "Dodgers" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _teamRunDelta: { $gte: 1 } }] },
				},
			},
		},
		{
			intent: "Red Sox concede a run",
			output: {
				filter: { team: "Red Sox" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _opponentRunDelta: { $gte: 1 } }] },
				},
			},
		},
		{
			intent: "Astros score 3+ in one inning",
			output: {
				filter: { team: "Astros" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _teamRunDelta: { $gte: 3 } }] },
				},
			},
		},
		{
			intent: "Mets losing by 5+",
			output: {
				filter: { team: "Mets" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _teamDeficit: { $gte: 5 } }] },
				},
			},
		},
		{
			intent: "between every MLB inning",
			output: {
				filter: { league: "MLB" },
				matcher: {
					type: "state_change",
					config: { event_type: "inning_change" },
				},
			},
		},
		{
			intent: "notify when Cubs game ends",
			output: {
				filter: { team: "Cubs" },
				matcher: {
					type: "state_change",
					config: { event_type: "game_end" },
				},
			},
		},
		{
			intent: "Giants first pitch",
			output: {
				filter: { team: "Giants" },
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
