import { env } from "../../../config/env";
import { logger } from "../../../lib/logger";
import { fetchTeamsByLeague, SUPPORTED_LEAGUES } from "./api";
import type { EspnScoreboardEvent } from "./types";

const TEAMS_REFRESH_MS = 24 * 60 * 60 * 1000; // 24h

interface CachedTeam {
	id: string;
	name: string;
	leagueSlug: string;
	leagueName: string;
}

interface GameCacheEntry {
	gameId: string;
	homeTeamId: string;
	awayTeamId: string;
	status: string; // ESPN status.type.description
	state: string; // pre/in/post
	leagueSlug: string;
}

// Map common league aliases (free-text) to slugs.
const LEAGUE_ALIASES: Record<string, string> = {
	"premier league": "eng.1",
	"english premier league": "eng.1",
	epl: "eng.1",
	"la liga": "esp.1",
	laliga: "esp.1",
	"spanish la liga": "esp.1",
	"serie a": "ita.1",
	"italian serie a": "ita.1",
	"ligue 1": "fra.1",
	"french ligue 1": "fra.1",
	mls: "usa.1",
	"major league soccer": "usa.1",
	"world cup": "fifa.world",
	"fifa world cup": "fifa.world",
	"champions league": "uefa.champions",
	"uefa champions league": "uefa.champions",
	ucl: "uefa.champions",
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

// --- Fuzzy matching ---

function normalize(s: string): string {
	return s
		.toLowerCase()
		.replace(/[()-]/g, " ")
		.replace(/[^\w\s]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

function matchScore(query: string, teamName: string): number {
	const qNorm = normalize(query);
	const tNorm = normalize(teamName);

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

// --- Teams Cache ---

class TeamsCache {
	private teams: CachedTeam[] = [];
	private lastRefresh = 0;
	private loading: Promise<void> | null = null;

	async ensureLoaded(): Promise<void> {
		if (
			this.teams.length > 0 &&
			Date.now() - this.lastRefresh < TEAMS_REFRESH_MS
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
		const all: CachedTeam[] = [];
		for (const league of SUPPORTED_LEAGUES) {
			const teams = await fetchTeamsByLeague(league.slug);
			if (teams.length === 0) {
				logger.warn(
					{ league: league.slug },
					"Soccer: got 0 teams for league — ESPN may be off-season or temporarily unavailable",
				);
			}
			for (const t of teams) {
				all.push({
					id: t.id,
					name: t.displayName,
					leagueSlug: league.slug,
					leagueName: league.displayName,
				});
			}
		}
		this.teams = all;
		this.lastRefresh = Date.now();
		logger.info(
			{ count: all.length, leagues: SUPPORTED_LEAGUES.length },
			"Soccer: teams cache loaded",
		);
	}

	async resolve(
		query: string,
		preferredLeagueSlug?: string,
	): Promise<{ id: string; name: string; leagueSlug: string } | null> {
		await this.ensureLoaded();

		const candidates = preferredLeagueSlug
			? this.teams.filter((t) => t.leagueSlug === preferredLeagueSlug)
			: this.teams;

		let bestMatch: CachedTeam | null = null;
		let bestScore = 0;

		for (const team of candidates) {
			const score = matchScore(query, team.name);
			if (score > bestScore) {
				bestScore = score;
				bestMatch = team;
			}
		}

		if (!bestMatch || bestScore < env.FUZZY_MATCH_MIN_SCORE) {
			logger.warn(
				{ query, bestScore, bestName: bestMatch?.name, preferredLeagueSlug },
				"Soccer: no confident team match",
			);
			return null;
		}

		logger.info(
			{
				query,
				teamId: bestMatch.id,
				teamName: bestMatch.name,
				leagueSlug: bestMatch.leagueSlug,
				bestScore,
			},
			"Soccer: resolved team",
		);

		return {
			id: bestMatch.id,
			name: bestMatch.name,
			leagueSlug: bestMatch.leagueSlug,
		};
	}
}

// --- Games Cache ---

class GamesCache {
	private games = new Map<string, GameCacheEntry>();
	private teamToGames = new Map<string, string[]>();

	update(events: Array<{ event: EspnScoreboardEvent; leagueSlug: string }>) {
		this.games.clear();
		this.teamToGames.clear();

		for (const { event, leagueSlug } of events) {
			const comp = event.competitions[0];
			if (!comp) continue;
			const home = comp.competitors.find((c) => c.homeAway === "home");
			const away = comp.competitors.find((c) => c.homeAway === "away");
			if (!home || !away) continue;

			const entry: GameCacheEntry = {
				gameId: event.id,
				homeTeamId: home.team.id,
				awayTeamId: away.team.id,
				status: comp.status.type.description,
				state: comp.status.type.state,
				leagueSlug,
			};
			this.games.set(event.id, entry);
			for (const teamId of [entry.homeTeamId, entry.awayTeamId]) {
				const existing = this.teamToGames.get(teamId) ?? [];
				existing.push(event.id);
				this.teamToGames.set(teamId, existing);
			}
		}

		logger.debug({ gameCount: this.games.size }, "Soccer: games cache updated");
	}

	getGame(gameId: string): GameCacheEntry | undefined {
		return this.games.get(gameId);
	}

	getGamesByTeam(teamId: string): GameCacheEntry[] {
		const ids = this.teamToGames.get(teamId) ?? [];
		return ids
			.map((id) => this.games.get(id))
			.filter((g): g is GameCacheEntry => g !== undefined);
	}
}

export const teamsCache = new TeamsCache();
export const gamesCache = new GamesCache();
