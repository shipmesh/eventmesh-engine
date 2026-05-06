import { logger } from "../../../lib/logger";
import type {
	EspnScoreboardEvent,
	EspnScoreboardResponse,
	EspnTeamRef,
	EspnTeamsResponse,
} from "./types";

const BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/soccer";

export const SUPPORTED_LEAGUES: ReadonlyArray<{
	slug: string;
	displayName: string;
}> = [
	{ slug: "fifa.world", displayName: "FIFA World Cup" },
	{ slug: "uefa.champions", displayName: "UEFA Champions League" },
	{ slug: "eng.1", displayName: "English Premier League" },
	{ slug: "esp.1", displayName: "Spanish LALIGA" },
	{ slug: "ita.1", displayName: "Italian Serie A" },
	{ slug: "fra.1", displayName: "French Ligue 1" },
	{ slug: "usa.1", displayName: "MLS" },
];

export function isSupportedLeague(slug: string): boolean {
	return SUPPORTED_LEAGUES.some((l) => l.slug === slug);
}

async function fetchJson<T>(url: string): Promise<T | null> {
	try {
		const res = await fetch(url);
		if (!res.ok) {
			logger.error({ status: res.status, url }, "Soccer API request failed");
			return null;
		}
		return (await res.json()) as T;
	} catch (err) {
		logger.error({ err, url }, "Soccer API fetch error");
		return null;
	}
}

export async function fetchScoreboardByLeague(
	leagueSlug: string,
): Promise<EspnScoreboardEvent[]> {
	const json = await fetchJson<EspnScoreboardResponse>(
		`${BASE_URL}/${leagueSlug}/scoreboard`,
	);
	return json?.events ?? [];
}

export async function fetchTeamsByLeague(
	leagueSlug: string,
): Promise<EspnTeamRef[]> {
	const json = await fetchJson<EspnTeamsResponse>(
		`${BASE_URL}/${leagueSlug}/teams?limit=1000`,
	);
	const entries = json?.sports?.[0]?.leagues?.[0]?.teams ?? [];
	return entries.map((e) => e.team);
}
