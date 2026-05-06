import { logger } from "../../../lib/logger";
import type { EspnTennisEvent, EspnTennisScoreboardResponse } from "./types";

const BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/tennis";

export const SUPPORTED_LEAGUES: ReadonlyArray<{
	slug: string;
	displayName: string;
	singlesGroupingSlug: string;
}> = [
	{
		slug: "atp",
		displayName: "ATP Tour",
		singlesGroupingSlug: "mens-singles",
	},
	{
		slug: "wta",
		displayName: "WTA Tour",
		singlesGroupingSlug: "womens-singles",
	},
];

export function isSupportedLeague(slug: string): boolean {
	return SUPPORTED_LEAGUES.some((l) => l.slug === slug);
}

async function fetchJson<T>(url: string): Promise<T | null> {
	try {
		const res = await fetch(url);
		if (!res.ok) {
			logger.error({ status: res.status, url }, "Tennis API request failed");
			return null;
		}
		return (await res.json()) as T;
	} catch (err) {
		logger.error({ err, url }, "Tennis API fetch error");
		return null;
	}
}

export async function fetchScoreboardByLeague(
	leagueSlug: string,
): Promise<EspnTennisEvent[]> {
	const json = await fetchJson<EspnTennisScoreboardResponse>(
		`${BASE_URL}/${leagueSlug}/scoreboard`,
	);
	return json?.events ?? [];
}
