import { z } from "zod";
import type { ConnectorPrompt } from "../../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"Soccer (association football) live scores and game tracking — Premier League, La Liga, Serie A, Ligue 1, MLS, UEFA Champions League, FIFA World Cup. Goal alerts, score thresholds, halftime/final notifications, deficit/lead tracking.",

	filterKeys: [
		{
			key: "team",
			type: "string",
			description:
				'Team name — will be resolved to team ID via fuzzy matching. Preserve the EXACT team reference from the user intent (e.g. "Real Madrid", "Man C", "Atletico", "Barcelona", "United States"). Pass it verbatim.',
			example: "Real Madrid",
		},
		{
			key: "league",
			type: "string",
			description:
				'League filter. Supported slugs: fifa.world, uefa.champions, eng.1, esp.1, ita.1, fra.1, usa.1. Friendly names accepted: "Premier League", "La Liga", "Serie A", "Ligue 1", "MLS", "Champions League", "World Cup".',
			example: "Premier League",
		},
	],

	matcherGuidance: [
		{
			type: "state_change",
			when: 'All score updates / generic game tracking ("Real Madrid game updates", "Man C live scores"): use state_change with event_type "score_update"',
			eventType: "score_update",
		},
		{
			type: "state_change",
			when: 'Game start ("Man C game start alerts", "notify when Barcelona kicks off"): use state_change with event_type "game_start"',
			eventType: "game_start",
		},
		{
			type: "state_change",
			when: 'Halftime ("halftime of every Premier League game", "halftime of Atletico vs Barcelona"): use state_change with event_type "halftime"',
			eventType: "halftime",
		},
		{
			type: "state_change",
			when: 'Final whistle / full time ("notify when Chelsea match ends", "Liverpool final score"): use state_change with event_type "game_end"',
			eventType: "game_end",
		},
		{
			type: "structured",
			when: 'Goal scored BY a team ("notify when Barcelona scores a goal"): use structured matcher with { _teamGoalDelta: { $gte: 1 } }. This fires only when the tracked team scores.',
		},
		{
			type: "structured",
			when: 'Goal scored AGAINST a team ("notify when Barcelona misses a goal", "notify when Real Madrid concedes"): use structured matcher with { _opponentGoalDelta: { $gte: 1 } }. "miss" in soccer context means the opponent scored against the tracked team.',
		},
		{
			type: "structured",
			when: 'Deficit / losing-by conditions ("Atletico losing by >1 goals", "Liverpool down 2+"): use structured with { _teamDeficit: { $gt: N } }. _teamDeficit is positive when the team is losing.',
		},
		{
			type: "structured",
			when: 'Score difference between sides ("score difference exceeds 2 in a US vs Spain match"): use structured with { scoreDiff: { $gt: N } } plus a team filter to scope it to that match.',
		},
		{
			type: "structured",
			when: 'Total goals in a match ("total goals in UK vs US match > 2"): use structured with { totalGoals: { $gt: N } } plus a team filter.',
		},
	],

	rules: [
		'When tracking a specific team, ALWAYS include a "team" filter with the team name verbatim.',
		'Preserve qualifiers in team names ("Man C" vs "Man U", "Atletico" vs "Athletic", "Real Madrid" vs "Real Sociedad"). Do NOT simplify.',
		"Use abstract underscore-prefixed fields for team-relative conditions: _teamScore, _opponentScore, _teamDeficit, _teamGoalDelta, _opponentGoalDelta.",
		'In soccer "miss a goal" almost always means "opponent scored against us" — map it to _opponentGoalDelta, NOT to a missed-shot event.',
		"_teamDeficit is positive when the tracked team is losing, negative when winning.",
		"Available structured fields: _teamScore, _opponentScore, _teamDeficit, _teamGoalDelta, _opponentGoalDelta, scoreDiff, totalGoals.",
		'For league-wide subscriptions ("halftime of every Premier League game") use the "league" filter alone, no team.',
		'The league filter accepts both slugs ("eng.1") and friendly names ("Premier League"); the connector resolves either.',
	],

	examples: [
		{
			intent: "Real Madrid game updates",
			output: {
				filter: { team: "Real Madrid" },
				matcher: {
					type: "state_change",
					config: { event_type: "score_update" },
				},
			},
		},
		{
			intent: "notify when Barcelona scores a goal",
			output: {
				filter: { team: "Barcelona" },
				matcher: {
					type: "structured",
					config: {
						conditions: [{ _teamGoalDelta: { $gte: 1 } }],
					},
				},
			},
		},
		{
			intent: "notify when Barcelona misses a goal",
			output: {
				filter: { team: "Barcelona" },
				matcher: {
					type: "structured",
					config: {
						conditions: [{ _opponentGoalDelta: { $gte: 1 } }],
					},
				},
			},
		},
		{
			intent: "Atletico is losing by >1 goals",
			output: {
				filter: { team: "Atletico" },
				matcher: {
					type: "structured",
					config: {
						conditions: [{ _teamDeficit: { $gt: 1 } }],
					},
				},
			},
		},
		{
			intent: "halftime of every Premier League game",
			output: {
				filter: { league: "Premier League" },
				matcher: {
					type: "state_change",
					config: { event_type: "halftime" },
				},
			},
		},
		{
			intent: "halftime of Atletico vs Barcelona score",
			output: {
				filter: { team: "Atletico" },
				matcher: {
					type: "state_change",
					config: { event_type: "halftime" },
				},
			},
		},
		{
			intent: "score difference exceeds 2 in a US vs Spain match",
			output: {
				filter: { team: "United States" },
				matcher: {
					type: "structured",
					config: {
						conditions: [{ scoreDiff: { $gt: 2 } }],
					},
				},
			},
		},
		{
			intent: "total goals in UK vs US match > 2",
			output: {
				filter: { team: "England" },
				matcher: {
					type: "structured",
					config: {
						conditions: [{ totalGoals: { $gt: 2 } }],
					},
				},
			},
		},
		{
			intent: "Man C game start alerts",
			output: {
				filter: { team: "Man C" },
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
