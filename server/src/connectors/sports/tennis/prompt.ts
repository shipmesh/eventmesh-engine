import { z } from "zod";
import type { ConnectorPrompt } from "../../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"Tennis live match tracking — ATP (men's) and WTA (women's) singles. Match start, set won, match end, score updates. Tournament-scoped subscriptions for the slams (Wimbledon, US Open, Australian Open, Roland Garros).",

	filterKeys: [
		{
			key: "player",
			type: "string",
			description:
				'Player name — resolved to a player ID via fuzzy matching against the currently active scoreboard. Preserve the EXACT player reference (e.g. "Djokovic", "Iga Swiatek", "Carlos Alcaraz", "Sabalenka"). Pass it verbatim. For ambiguous last names like "Williams", prefer including the first name.',
			example: "Alcaraz",
		},
		{
			key: "league",
			type: "string",
			description:
				'Tour filter. Supported slugs: atp, wta. Friendly names accepted: "ATP", "WTA", "ATP Tour", "WTA Tour", "men", "women".',
			example: "ATP",
		},
		{
			key: "tournament",
			type: "string",
			description:
				'Tournament name — case-insensitive substring match against the ESPN tournament name (e.g. "Wimbledon", "US Open", "Australian Open", "Roland Garros"). "French Open" is normalized to "Roland Garros".',
			example: "Wimbledon",
		},
	],

	matcherGuidance: [
		{
			type: "state_change",
			when: 'Generic match tracking ("Alcaraz match updates", "Wimbledon final updates"): use state_change with event_type "score_update".',
			eventType: "score_update",
		},
		{
			type: "state_change",
			when: 'Match start ("notify when Djokovic starts playing"): use state_change with event_type "match_start".',
			eventType: "match_start",
		},
		{
			type: "state_change",
			when: 'A set was won by either player ("notify when Sabalenka wins or loses a set", "any set completed in Wimbledon"): use state_change with event_type "set_won". Combine with a player filter to scope it.',
			eventType: "set_won",
		},
		{
			type: "state_change",
			when: 'Match end / final result ("notify me when the Wimbledon final ends", "Alcaraz match result"): use state_change with event_type "match_end".',
			eventType: "match_end",
		},
		{
			type: "structured",
			when: 'Player wins a set ("notify when Djokovic wins a set"): use structured with { _playerSetDelta: { $gte: 1 } }.',
		},
		{
			type: "structured",
			when: 'Player loses a set ("notify when Sabalenka loses a set"): use structured with { _opponentSetDelta: { $gte: 1 } }.',
		},
		{
			type: "structured",
			when: 'Player is down a set ("Alcaraz losing the match", "Sinner is down a set"): use structured with { _playerSetDeficit: { $gte: 1 } }.',
		},
	],

	rules: [
		'When tracking a specific player, ALWAYS include a "player" filter with the player name verbatim.',
		"Use abstract underscore-prefixed fields for player-relative conditions: _playerSetsWon, _opponentSetsWon, _playerSetDeficit, _playerSetDelta, _opponentSetDelta, _playerGamesInSet, _opponentGamesInSet.",
		"_playerSetDeficit is positive when the tracked player is losing the match (in sets).",
		"Available structured fields: _playerSetsWon, _opponentSetsWon, _playerSetDeficit, _playerSetDelta, _opponentSetDelta, _playerGamesInSet, _opponentGamesInSet, scoreDiff, currentSet, homeSetsWon, awaySetsWon.",
		"Tennis is individual — there is no team, only a player. Doubles is not supported (singles only).",
		'For tour-wide subscriptions ("any ATP match starting") use the "league" filter alone, no player.',
		'For tournament-scoped subscriptions ("anything happening at Wimbledon") use the "tournament" filter alone or combined with a player.',
		"Break-point detection and individual game tracking aren't supported — only sets, current-set games, and match state.",
		'For ambiguous surnames ("Williams" → Serena vs Venus, "Murray" → Andy vs Jamie), include a first name in the player field.',
	],

	examples: [
		{
			intent: "Alcaraz match updates",
			output: {
				filter: { player: "Alcaraz" },
				matcher: {
					type: "state_change",
					config: { event_type: "score_update" },
				},
			},
		},
		{
			intent: "notify when Djokovic wins a set",
			output: {
				filter: { player: "Djokovic" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _playerSetDelta: { $gte: 1 } }] },
				},
			},
		},
		{
			intent: "notify when Sabalenka loses a set",
			output: {
				filter: { player: "Sabalenka" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _opponentSetDelta: { $gte: 1 } }] },
				},
			},
		},
		{
			intent: "Wimbledon final updates",
			output: {
				filter: { tournament: "Wimbledon" },
				matcher: {
					type: "state_change",
					config: { event_type: "score_update" },
				},
			},
		},
		{
			intent: "notify when the Roland Garros final ends",
			output: {
				filter: { tournament: "Roland Garros" },
				matcher: {
					type: "state_change",
					config: { event_type: "match_end" },
				},
			},
		},
		{
			intent: "Alcaraz match start",
			output: {
				filter: { player: "Alcaraz" },
				matcher: {
					type: "state_change",
					config: { event_type: "match_start" },
				},
			},
		},
		{
			intent: "Iga Swiatek is losing the match",
			output: {
				filter: { player: "Iga Swiatek" },
				matcher: {
					type: "structured",
					config: { conditions: [{ _playerSetDeficit: { $gte: 1 } }] },
				},
			},
		},
		{
			intent: "any ATP match starting",
			output: {
				filter: { league: "ATP" },
				matcher: {
					type: "state_change",
					config: { event_type: "match_start" },
				},
			},
		},
	],

	filterSchema: z
		.object({
			player: z.string().min(1).optional(),
			league: z.string().min(1).optional(),
			tournament: z.string().min(1).optional(),
		})
		.refine((data) => data.player || data.league || data.tournament, {
			message:
				"At least one of 'player', 'league', or 'tournament' is required",
		}),
};
