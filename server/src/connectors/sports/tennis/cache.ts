import { env } from "../../../config/env";
import { logger } from "../../../lib/logger";
import { fetchScoreboardByLeague, SUPPORTED_LEAGUES } from "./api";
import type { EspnTennisEvent } from "./types";

const ATHLETES_REFRESH_MS = 60 * 60 * 1000; // 1h — scoreboard rosters change as draws progress

interface CachedAthlete {
	id: string;
	name: string;
	leagueSlug: string;
}

interface MatchCacheEntry {
	matchId: string;
	homePlayerId: string;
	awayPlayerId: string;
	tournament: string;
	leagueSlug: string;
	state: string;
	status: string;
}

const LEAGUE_ALIASES: Record<string, string> = {
	atp: "atp",
	wta: "wta",
	"atp tour": "atp",
	"wta tour": "wta",
	men: "atp",
	mens: "atp",
	"men's": "atp",
	"mens tour": "atp",
	women: "wta",
	womens: "wta",
	"women's": "wta",
	"womens tour": "wta",
};

export function resolveLeagueSlug(input: string): string | null {
	const norm = input.trim().toLowerCase();
	if (SUPPORTED_LEAGUES.some((l) => l.slug === norm)) return norm;
	const alias = LEAGUE_ALIASES[norm];
	if (alias) return alias;
	const byName = SUPPORTED_LEAGUES.find(
		(l) => l.displayName.toLowerCase() === norm,
	);
	return byName?.slug ?? null;
}

// Common tournament aliases — French Open is officially "Roland Garros" on ESPN.
const TOURNAMENT_ALIASES: Record<string, string> = {
	"french open": "roland garros",
	"the championships wimbledon": "wimbledon",
	"us open tennis": "us open",
};

export function normalizeTournamentQuery(input: string): string {
	const norm = input.trim().toLowerCase();
	return TOURNAMENT_ALIASES[norm] ?? norm;
}

// --- Fuzzy matching (mirrors soccer/cache.ts) ---

function normalize(s: string): string {
	return s
		.toLowerCase()
		.replace(/[()-]/g, " ")
		.replace(/[^\w\s]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

function matchScore(query: string, name: string): number {
	const qNorm = normalize(query);
	const tNorm = normalize(name);

	if (tNorm === qNorm) return 1.0;

	const qWords = qNorm.split(" ");
	const tWords = tNorm.split(" ");
	const allQueryWordsMatch = qWords.every((qw) =>
		tWords.some((tw) => tw === qw),
	);
	if (allQueryWordsMatch) {
		const coverage = qWords.length / tWords.length;
		return 0.85 + coverage * 0.1;
	}

	if (tNorm.startsWith(qNorm)) return 0.85;
	if (tNorm.includes(qNorm)) return 0.75;

	const matchedWords = qWords.filter((qw) =>
		tWords.some((tw) => tw.startsWith(qw) || qw.startsWith(tw)),
	);
	if (matchedWords.length === 0) return 0;

	const queryMatch = matchedWords.length / qWords.length;
	const teamCoverage = matchedWords.length / tWords.length;
	return queryMatch * 0.5 + teamCoverage * 0.2;
}

// --- Athletes cache ---
// Populated from scoreboard polls. ESPN exposes ~15k athletes total via the
// core API but only as $ref objects (one HTTP call per athlete to expand) —
// prefetching is impractical, so we resolve from currently-rostered players
// across active tournaments. That covers virtually every alert intent in
// practice (people set up alerts for players who are *playing*).

class AthletesCache {
	private athletes = new Map<string, CachedAthlete>(); // id → athlete
	private lastRefresh = 0;
	private loading: Promise<void> | null = null;

	updateFromEvents(
		entries: Array<{ event: EspnTennisEvent; leagueSlug: string }>,
	) {
		for (const { event, leagueSlug } of entries) {
			for (const grouping of event.groupings) {
				for (const competition of grouping.competitions) {
					for (const competitor of competition.competitors) {
						const athlete = competitor.athlete;
						if (!athlete) continue;
						const name = athlete.displayName || athlete.fullName || "";
						if (!name) continue;
						this.athletes.set(competitor.id, {
							id: competitor.id,
							name,
							leagueSlug,
						});
					}
				}
			}
		}
		this.lastRefresh = Date.now();
	}

	async ensureLoaded(): Promise<void> {
		if (
			this.athletes.size > 0 &&
			Date.now() - this.lastRefresh < ATHLETES_REFRESH_MS
		) {
			return;
		}
		if (this.loading) {
			await this.loading;
			return;
		}
		this.loading = this.load();
		try {
			await this.loading;
		} finally {
			this.loading = null;
		}
	}

	private async load(): Promise<void> {
		const entries: Array<{ event: EspnTennisEvent; leagueSlug: string }> = [];
		for (const league of SUPPORTED_LEAGUES) {
			const events = await fetchScoreboardByLeague(league.slug);
			for (const event of events) {
				entries.push({ event, leagueSlug: league.slug });
			}
		}
		this.updateFromEvents(entries);
		logger.info(
			{
				count: this.athletes.size,
				leagues: SUPPORTED_LEAGUES.length,
			},
			"Tennis: athletes cache loaded from scoreboard",
		);
	}

	async resolve(
		query: string,
		preferredLeagueSlug?: string,
	): Promise<{ id: string; name: string; leagueSlug: string } | null> {
		await this.ensureLoaded();

		if (this.athletes.size === 0) {
			logger.warn(
				{ query },
				"Tennis: athletes cache is empty — scoreboard returned no events",
			);
			return null;
		}

		const candidates = preferredLeagueSlug
			? [...this.athletes.values()].filter(
					(a) => a.leagueSlug === preferredLeagueSlug,
				)
			: [...this.athletes.values()];

		let best: CachedAthlete | null = null;
		let bestScore = 0;
		for (const athlete of candidates) {
			const score = matchScore(query, athlete.name);
			if (score > bestScore) {
				bestScore = score;
				best = athlete;
			}
		}

		if (!best || bestScore < env.FUZZY_MATCH_MIN_SCORE) {
			logger.warn(
				{ query, bestScore, bestName: best?.name, preferredLeagueSlug },
				"Tennis: no confident athlete match",
			);
			return null;
		}

		logger.info(
			{
				query,
				athleteId: best.id,
				athleteName: best.name,
				leagueSlug: best.leagueSlug,
				bestScore,
			},
			"Tennis: resolved athlete",
		);

		return { id: best.id, name: best.name, leagueSlug: best.leagueSlug };
	}

	size(): number {
		return this.athletes.size;
	}
}

// --- Matches cache (used for filter validation / debugging) ---

class MatchesCache {
	private matches = new Map<string, MatchCacheEntry>();
	private playerToMatches = new Map<string, string[]>();

	update(
		entries: Array<{
			competitionId: string;
			homePlayerId: string;
			awayPlayerId: string;
			tournament: string;
			leagueSlug: string;
			state: string;
			status: string;
		}>,
	) {
		this.matches.clear();
		this.playerToMatches.clear();
		for (const e of entries) {
			const entry: MatchCacheEntry = {
				matchId: e.competitionId,
				homePlayerId: e.homePlayerId,
				awayPlayerId: e.awayPlayerId,
				tournament: e.tournament,
				leagueSlug: e.leagueSlug,
				state: e.state,
				status: e.status,
			};
			this.matches.set(e.competitionId, entry);
			for (const id of [e.homePlayerId, e.awayPlayerId]) {
				const existing = this.playerToMatches.get(id) ?? [];
				existing.push(e.competitionId);
				this.playerToMatches.set(id, existing);
			}
		}
	}

	getMatch(id: string): MatchCacheEntry | undefined {
		return this.matches.get(id);
	}

	getMatchesByPlayer(playerId: string): MatchCacheEntry[] {
		const ids = this.playerToMatches.get(playerId) ?? [];
		return ids
			.map((id) => this.matches.get(id))
			.filter((m): m is MatchCacheEntry => m !== undefined);
	}
}

export const athletesCache = new AthletesCache();
export const matchesCache = new MatchesCache();
