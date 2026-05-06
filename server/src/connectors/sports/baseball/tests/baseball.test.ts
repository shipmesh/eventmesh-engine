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
import { baseballNormalizer } from "../normalizer";

beforeAll(async () => {
	await runMigrations();
});

describe("ESPN baseball API (real network)", () => {
	it("returns MLB scoreboard with valid event shape", async () => {
		const events = await fetchScoreboardByLeague("mlb");
		expect(Array.isArray(events)).toBe(true);
		if (events.length > 0) {
			const first = events[0]!;
			expect(typeof first.id).toBe("string");
			const comp = first.competitions[0];
			expect(comp).toBeDefined();
			expect(comp!.competitors.length).toBe(2);
		}
	});

	it("loads MLB teams", async () => {
		for (const league of SUPPORTED_LEAGUES) {
			const teams = await fetchTeamsByLeague(league.slug);
			expect(teams.length).toBeGreaterThan(0);
			expect(typeof teams[0]!.id).toBe("string");
		}
	}, 30_000);
});

describe("isSupportedLeague", () => {
	it("accepts mlb and rejects others", () => {
		expect(isSupportedLeague("mlb")).toBe(true);
		expect(isSupportedLeague("college-baseball")).toBe(false);
	});
});

describe("resolveLeagueSlug", () => {
	it("resolves friendly names", () => {
		expect(resolveLeagueSlug("MLB")).toBe("mlb");
		expect(resolveLeagueSlug("Major League Baseball")).toBe("mlb");
	});

	it("returns null for unsupported leagues", () => {
		expect(resolveLeagueSlug("NPB")).toBeNull();
	});
});

describe("teamsCache.resolve", () => {
	it("resolves Yankees", async () => {
		const match = await teamsCache.resolve("Yankees");
		expect(match).not.toBeNull();
		expect(match!.name.toLowerCase()).toContain("yankees");
	}, 60_000);

	it("resolves Boston Red Sox", async () => {
		const match = await teamsCache.resolve("Boston Red Sox");
		expect(match).not.toBeNull();
		expect(match!.name.toLowerCase()).toContain("red sox");
	}, 60_000);

	it("returns null for a clearly bogus name", async () => {
		const match = await teamsCache.resolve(
			"definitely-not-a-real-baseball-team-zzz-9999",
		);
		expect(match).toBeNull();
	}, 60_000);
});

describe("baseballNormalizer.resolveFilter", () => {
	it("rewrites team to teamIds and stores _teamId in matcherConfig", async () => {
		const result = await baseballNormalizer.resolveFilter({ team: "Yankees" });
		expect(result.filter.team).toBeUndefined();
		expect(typeof result.filter.teamIds).toBe("string");
		expect(result.matcherConfig?._teamId).toBe(result.filter.teamIds);
	}, 60_000);

	it("normalizes friendly league name", async () => {
		const result = await baseballNormalizer.resolveFilter({ league: "MLB" });
		expect(result.filter.league).toBe("mlb");
	});

	it("throws 422 for an unsupported league", async () => {
		try {
			await baseballNormalizer.resolveFilter({ league: "NPB" });
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});
});

describe("baseballNormalizer.preprocessMatcher", () => {
	const baseEvent: CanonicalEvent = {
		id: "baseball-1-update",
		connectorId: "baseball",
		type: "score_update",
		timestamp: new Date().toISOString(),
		meta: { teamIds: ["100", "200"] },
		text: null,
		fields: {
			homeTeamId: "100",
			awayTeamId: "200",
			homeScore: 2,
			awayScore: 5,
			homeRunDelta: 0,
			awayRunDelta: 1,
			homeDeficit: 3,
			awayDeficit: -3,
		},
	};

	it("rewrites _teamRunDelta to homeRunDelta when team is home", () => {
		const out = baseballNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "100",
			conditions: [{ _teamRunDelta: { $gte: 1 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("homeRunDelta");
	});

	it("rewrites _opponentRunDelta when team is away", () => {
		const out = baseballNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "200",
			conditions: [{ _opponentRunDelta: { $gte: 1 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("homeRunDelta");
	});

	it("passes through non-abstract fields untouched", () => {
		const out = baseballNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "100",
			conditions: [{ scoreDiff: { $gt: 3 } }, { totalRuns: { $gt: 7 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("scoreDiff");
		expect(conds[1]).toHaveProperty("totalRuns");
	});
});
