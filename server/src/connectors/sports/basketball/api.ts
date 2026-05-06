import { logger } from "../../../lib/logger";
import type {
	EspnScoreboardEvent,
	EspnScoreboardResponse,
	EspnTeamRef,
	EspnTeamsResponse,
} from "./types";

const BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball";

export const SUPPORTED_LEAGUES: ReadonlyArray<{
	slug: string;
	displayName: string;
}> = [{ slug: "nba", displayName: "NBA" }];

export function isSupportedLeague(slug: string): boolean {
	return SUPPORTED_LEAGUES.some((l) => l.slug === slug);
}

async function fetchJson<T>(url: string): Promise<T | null> {
	try {
		const res = await fetch(url);
		if (!res.ok) {
			logger.error(
				{ status: res.status, url },
				"Basketball API request failed",
			);
			return null;
		}
		return (await res.json()) as T;
	} catch (err) {
		logger.error({ err, url }, "Basketball API fetch error");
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
