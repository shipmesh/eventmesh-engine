import { beforeAll, describe, expect, it } from "bun:test";
import { HTTPException } from "hono/http-exception";
import { runMigrations } from "../../../../db/migrate";
import type { CanonicalEvent } from "../../types";
import {
	fetchScoreboardByLeague,
	fetchTeamsByLeague,
	isSupportedLeague,
	SUPPORTED_LEAGUES,
} from "../api";
import { resolveLeagueSlug, teamsCache } from "../cache";
import { basketballNormalizer } from "../normalizer";

beforeAll(async () => {
	await runMigrations();
});

describe("ESPN basketball API (real network)", () => {
	it("returns NBA scoreboard with valid event shape", async () => {
		const events = await fetchScoreboardByLeague("nba");
		expect(Array.isArray(events)).toBe(true);
		if (events.length > 0) {
			const first = events[0]!;
			expect(typeof first.id).toBe("string");
			const comp = first.competitions[0];
			expect(comp).toBeDefined();
			expect(comp!.competitors.length).toBe(2);
			const homeAway = comp!.competitors.map((c) => c.homeAway).sort();
			expect(homeAway).toEqual(["away", "home"]);
		}
	});

	it("loads teams for NBA", async () => {
		for (const league of SUPPORTED_LEAGUES) {
			const teams = await fetchTeamsByLeague(league.slug);
			expect(teams.length).toBeGreaterThan(0);
			expect(typeof teams[0]!.id).toBe("string");
			expect(typeof teams[0]!.displayName).toBe("string");
		}
	}, 30_000);
});

describe("isSupportedLeague", () => {
	it("accepts nba and rejects others", () => {
		expect(isSupportedLeague("nba")).toBe(true);
		expect(isSupportedLeague("ncaa")).toBe(false);
		expect(isSupportedLeague("wnba")).toBe(false);
	});
});

describe("resolveLeagueSlug", () => {
	it("resolves friendly names", () => {
		expect(resolveLeagueSlug("NBA")).toBe("nba");
		expect(resolveLeagueSlug("National Basketball Association")).toBe("nba");
	});

	it("returns null for unsupported leagues", () => {
		expect(resolveLeagueSlug("Euroleague")).toBeNull();
		expect(resolveLeagueSlug("NCAA")).toBeNull();
	});
});

describe("teamsCache.resolve", () => {
	it("resolves Lakers", async () => {
		const match = await teamsCache.resolve("Lakers");
		expect(match).not.toBeNull();
		expect(match!.name.toLowerCase()).toContain("lakers");
		expect(match!.leagueSlug).toBe("nba");
	}, 60_000);

	it("resolves Boston Celtics", async () => {
		const match = await teamsCache.resolve("Boston Celtics");
		expect(match).not.toBeNull();
		expect(match!.name.toLowerCase()).toContain("celtics");
	}, 60_000);

	it("returns null for a clearly bogus name", async () => {
		const match = await teamsCache.resolve(
			"definitely-not-a-real-basketball-team-zzz-9999",
		);
		expect(match).toBeNull();
	}, 60_000);
});

describe("basketballNormalizer.resolveFilter", () => {
	it("rewrites team to teamIds and stores _teamId in matcherConfig", async () => {
		const result = await basketballNormalizer.resolveFilter({
			team: "Lakers",
		});
		expect(result.filter.team).toBeUndefined();
		expect(typeof result.filter.teamIds).toBe("string");
		expect(result.matcherConfig?._teamId).toBe(result.filter.teamIds);
	}, 60_000);

	it("normalizes a friendly league name to a slug", async () => {
		const result = await basketballNormalizer.resolveFilter({ league: "NBA" });
		expect(result.filter.league).toBe("nba");
	});

	it("throws 422 for an unsupported league", async () => {
		try {
			await basketballNormalizer.resolveFilter({ league: "Euroleague" });
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});

	it("throws 422 when a team cannot be resolved", async () => {
		try {
			await basketballNormalizer.resolveFilter({
				team: "definitely-not-a-real-basketball-team-zzz-9999",
			});
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	}, 60_000);
});

describe("basketballNormalizer.preprocessMatcher", () => {
	const baseEvent: CanonicalEvent = {
		id: "basketball-1-update",
		connectorId: "basketball",
		type: "score_update",
		timestamp: new Date().toISOString(),
		meta: { teamIds: ["100", "200"] },
		text: null,
		fields: {
			homeTeamId: "100",
			awayTeamId: "200",
			homeScore: 88,
			awayScore: 92,
			homeScoreDelta: 0,
			awayScoreDelta: 2,
			homeDeficit: 4,
			awayDeficit: -4,
		},
	};

	it("rewrites _teamScore to homeScore when team is home", () => {
		const out = basketballNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "100",
			conditions: [{ _teamScore: { $gt: 100 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("homeScore");
	});

	it("rewrites _teamDeficit to awayDeficit when team is away", () => {
		const out = basketballNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "200",
			conditions: [{ _teamDeficit: { $gte: 10 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("awayDeficit");
	});

	it("passes through non-abstract fields untouched", () => {
		const out = basketballNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "100",
			conditions: [{ scoreDiff: { $gt: 5 } }, { totalPoints: { $gt: 200 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("scoreDiff");
		expect(conds[1]).toHaveProperty("totalPoints");
	});
});
