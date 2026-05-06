import { z } from "zod";
import type { ConnectorPrompt } from "../../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"American football live scores and game tracking — NFL. Score thresholds, scoring plays, quarter transitions, halftime, final notifications.",

	filterKeys: [
		{
			key: "team",
			type: "string",
			description:
				'Team name — will be resolved to team ID via fuzzy matching. Preserve the EXACT team reference (e.g. "Chiefs", "Dallas Cowboys", "49ers"). Pass it verbatim.',
			example: "Chiefs",
		},
		{
			key: "league",
			type: "string",
			description:
				'League filter. Supported slug: nfl. Friendly name accepted: "NFL".',
			example: "NFL",
		},
	],

	matcherGuidance: [
		{
			type: "state_change",
			when: 'Generic game tracking ("Chiefs game updates"): use state_change with event_type "score_update"',
			eventType: "score_update",
		},
		{
			type: "state_change",
			when: 'Game start / kickoff: use state_change with event_type "game_start"',
			eventType: "game_start",
		},
		{
			type: "state_change",
			when: 'Halftime ("halftime of every NFL game"): use state_change with event_type "halftime"',
			eventType: "halftime",
		},
		{
			type: "state_change",
			when: 'End of quarter ("end of Q1", "between quarters"): use state_change with event_type "quarter_end"',
			eventType: "quarter_end",
		},
		{
			type: "state_change",
			when: 'Final score / game ends: use state_change with event_type "game_end"',
			eventType: "game_end",
		},
		{
			type: "state_change",
			when: 'Any scoring play ("notify when Chiefs score"): use state_change with event_type "score_change"',
			eventType: "score_change",
		},
		{
			type: "structured",
			when: "Touchdown alerts (delta of 6-8): use structured with { _teamScoreDelta: { $gte: 6 } }. NFL TD = 6 points; usually 7 with PAT, 8 with 2-pt conversion.",
		},
		{
			type: "structured",
			when: "Field goal alerts (delta of 3): use structured with { _teamScoreDelta: { $eq: 3 } }.",
		},
		{
			type: "structured",
			when: "Deficit / losing-by conditions: use structured with { _teamDeficit: { $gt: N } }.",
		},
		{
			type: "structured",
			when: "Total points or score difference between sides: use structured with totalPoints or scoreDiff plus a team filter.",
		},
	],

	rules: [
		'When tracking a specific team, ALWAYS include a "team" filter with the team name verbatim.',
		"Use abstract underscore-prefixed fields for team-relative conditions: _teamScore, _opponentScore, _teamDeficit, _teamScoreDelta, _opponentScoreDelta.",
		"_teamDeficit is positive when the tracked team is losing, negative when winning.",
		"Available structured fields: _teamScore, _opponentScore, _teamDeficit, _teamScoreDelta, _opponentScoreDelta, scoreDiff, totalPoints.",
		"In NFL, score deltas are non-uniform (1, 2, 3, 6, 7, 8). A delta of 7 is almost always a TD+PAT.",
		'For league-wide subscriptions ("halftime of every NFL game") use the "league" filter alone, no team.',
	],

	examples: [
		{
			intent: "Chiefs game updates",
			output: {
				filter: { team: "Chiefs" },
				matcher: {
					type: "state_change",
					config: { event_type: "score_update" },
				},
			},
		},
		{
			intent: "notify when Cowboys score a touchdown",
			output: {
				filter: { team: "Cowboys" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _teamScoreDelta: { $gte: 6 } }] },
				},
			},
		},
		{
			intent: "halftime of every NFL game",
			output: {
				filter: { league: "NFL" },
				matcher: {
					type: "state_change",
					config: { event_type: "halftime" },
				},
			},
		},
		{
			intent: "49ers losing by 14+",
			output: {
				filter: { team: "49ers" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _teamDeficit: { $gte: 14 } }] },
				},
			},
		},
		{
			intent: "notify when Eagles game ends",
			output: {
				filter: { team: "Eagles" },
				matcher: {
					type: "state_change",
					config: { event_type: "game_end" },
				},
			},
		},
		{
			intent: "Bills kickoff alerts",
			output: {
				filter: { team: "Bills" },
				matcher: {
					type: "state_change",
					config: { event_type: "game_start" },
				},
			},
		},
		{
			intent: "any score in the Packers game",
			output: {
				filter: { team: "Packers" },
				matcher: {
					type: "state_change",
					config: { event_type: "score_change" },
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
