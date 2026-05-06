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
import { footballNormalizer } from "../normalizer";

beforeAll(async () => {
	await runMigrations();
});

describe("ESPN football API (real network)", () => {
	it("returns NFL scoreboard with valid event shape", async () => {
		const events = await fetchScoreboardByLeague("nfl");
		expect(Array.isArray(events)).toBe(true);
		if (events.length > 0) {
			const first = events[0]!;
			expect(typeof first.id).toBe("string");
			const comp = first.competitions[0];
			expect(comp).toBeDefined();
			expect(comp!.competitors.length).toBe(2);
		}
	});

	it("loads NFL teams", async () => {
		for (const league of SUPPORTED_LEAGUES) {
			const teams = await fetchTeamsByLeague(league.slug);
			expect(teams.length).toBeGreaterThan(0);
			expect(typeof teams[0]!.id).toBe("string");
		}
	}, 30_000);
});

describe("isSupportedLeague", () => {
	it("accepts nfl and rejects others", () => {
		expect(isSupportedLeague("nfl")).toBe(true);
		expect(isSupportedLeague("college-football")).toBe(false);
		expect(isSupportedLeague("cfl")).toBe(false);
	});
});

describe("resolveLeagueSlug", () => {
	it("resolves friendly names", () => {
		expect(resolveLeagueSlug("NFL")).toBe("nfl");
		expect(resolveLeagueSlug("National Football League")).toBe("nfl");
	});

	it("returns null for unsupported leagues", () => {
		expect(resolveLeagueSlug("CFL")).toBeNull();
		expect(resolveLeagueSlug("NCAAF")).toBeNull();
	});
});

describe("teamsCache.resolve", () => {
	it("resolves Chiefs", async () => {
		const match = await teamsCache.resolve("Chiefs");
		expect(match).not.toBeNull();
		expect(match!.name.toLowerCase()).toContain("chiefs");
	}, 60_000);

	it("resolves Dallas Cowboys", async () => {
		const match = await teamsCache.resolve("Dallas Cowboys");
		expect(match).not.toBeNull();
		expect(match!.name.toLowerCase()).toContain("cowboys");
	}, 60_000);

	it("returns null for a clearly bogus name", async () => {
		const match = await teamsCache.resolve(
			"definitely-not-a-real-football-team-zzz-9999",
		);
		expect(match).toBeNull();
	}, 60_000);
});

describe("footballNormalizer.resolveFilter", () => {
	it("rewrites team to teamIds and stores _teamId in matcherConfig", async () => {
		const result = await footballNormalizer.resolveFilter({ team: "Chiefs" });
		expect(result.filter.team).toBeUndefined();
		expect(typeof result.filter.teamIds).toBe("string");
		expect(result.matcherConfig?._teamId).toBe(result.filter.teamIds);
	}, 60_000);

	it("normalizes friendly league name", async () => {
		const result = await footballNormalizer.resolveFilter({ league: "NFL" });
		expect(result.filter.league).toBe("nfl");
	});

	it("throws 422 for an unsupported league", async () => {
		try {
			await footballNormalizer.resolveFilter({ league: "CFL" });
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});
});

describe("footballNormalizer.preprocessMatcher", () => {
	const baseEvent: CanonicalEvent = {
		id: "football-1-update",
		connectorId: "football",
		type: "score_update",
		timestamp: new Date().toISOString(),
		meta: { teamIds: ["100", "200"] },
		text: null,
		fields: {
			homeTeamId: "100",
			awayTeamId: "200",
			homeScore: 14,
			awayScore: 21,
			homeScoreDelta: 0,
			awayScoreDelta: 7,
			homeDeficit: 7,
			awayDeficit: -7,
		},
	};

	it("rewrites _teamScoreDelta to homeScoreDelta when team is home", () => {
		const out = footballNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "100",
			conditions: [{ _teamScoreDelta: { $gte: 6 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("homeScoreDelta");
	});

	it("rewrites _teamDeficit to awayDeficit when team is away", () => {
		const out = footballNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "200",
			conditions: [{ _teamDeficit: { $gte: 14 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("awayDeficit");
	});

	it("passes through non-abstract fields untouched", () => {
		const out = footballNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "100",
			conditions: [{ scoreDiff: { $gt: 7 } }, { totalPoints: { $gt: 50 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("scoreDiff");
		expect(conds[1]).toHaveProperty("totalPoints");
	});
});
