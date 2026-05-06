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
import { hockeyNormalizer } from "../normalizer";

beforeAll(async () => {
	await runMigrations();
});

describe("ESPN hockey API (real network)", () => {
	it("returns NHL scoreboard with valid event shape", async () => {
		const events = await fetchScoreboardByLeague("nhl");
		expect(Array.isArray(events)).toBe(true);
		if (events.length > 0) {
			const first = events[0]!;
			expect(typeof first.id).toBe("string");
			const comp = first.competitions[0];
			expect(comp).toBeDefined();
			expect(comp!.competitors.length).toBe(2);
		}
	});

	it("loads NHL teams", async () => {
		for (const league of SUPPORTED_LEAGUES) {
			const teams = await fetchTeamsByLeague(league.slug);
			expect(teams.length).toBeGreaterThan(0);
			expect(typeof teams[0]!.id).toBe("string");
		}
	}, 30_000);
});

describe("isSupportedLeague", () => {
	it("accepts nhl and rejects others", () => {
		expect(isSupportedLeague("nhl")).toBe(true);
		expect(isSupportedLeague("ahl")).toBe(false);
	});
});

describe("resolveLeagueSlug", () => {
	it("resolves friendly names", () => {
		expect(resolveLeagueSlug("NHL")).toBe("nhl");
		expect(resolveLeagueSlug("National Hockey League")).toBe("nhl");
	});

	it("returns null for unsupported leagues", () => {
		expect(resolveLeagueSlug("KHL")).toBeNull();
	});
});

describe("teamsCache.resolve", () => {
	it("resolves Maple Leafs", async () => {
		const match = await teamsCache.resolve("Maple Leafs");
		expect(match).not.toBeNull();
		expect(match!.name.toLowerCase()).toContain("maple leafs");
	}, 60_000);

	it("resolves Bruins", async () => {
		const match = await teamsCache.resolve("Bruins");
		expect(match).not.toBeNull();
		expect(match!.name.toLowerCase()).toContain("bruins");
	}, 60_000);

	it("returns null for a clearly bogus name", async () => {
		const match = await teamsCache.resolve(
			"definitely-not-a-real-hockey-team-zzz-9999",
		);
		expect(match).toBeNull();
	}, 60_000);
});

describe("hockeyNormalizer.resolveFilter", () => {
	it("rewrites team to teamIds and stores _teamId in matcherConfig", async () => {
		const result = await hockeyNormalizer.resolveFilter({ team: "Bruins" });
		expect(result.filter.team).toBeUndefined();
		expect(typeof result.filter.teamIds).toBe("string");
		expect(result.matcherConfig?._teamId).toBe(result.filter.teamIds);
	}, 60_000);

	it("normalizes friendly league name", async () => {
		const result = await hockeyNormalizer.resolveFilter({ league: "NHL" });
		expect(result.filter.league).toBe("nhl");
	});

	it("throws 422 for an unsupported league", async () => {
		try {
			await hockeyNormalizer.resolveFilter({ league: "KHL" });
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});
});

describe("hockeyNormalizer.preprocessMatcher", () => {
	const baseEvent: CanonicalEvent = {
		id: "hockey-1-update",
		connectorId: "hockey",
		type: "score_update",
		timestamp: new Date().toISOString(),
		meta: { teamIds: ["100", "200"] },
		text: null,
		fields: {
			homeTeamId: "100",
			awayTeamId: "200",
			homeScore: 1,
			awayScore: 3,
			homeGoalDelta: 0,
			awayGoalDelta: 1,
			homeDeficit: 2,
			awayDeficit: -2,
		},
	};

	it("rewrites _teamGoalDelta to homeGoalDelta when team is home", () => {
		const out = hockeyNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "100",
			conditions: [{ _teamGoalDelta: { $gte: 1 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("homeGoalDelta");
	});

	it("rewrites _opponentGoalDelta when team is away", () => {
		const out = hockeyNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "200",
			conditions: [{ _opponentGoalDelta: { $gte: 1 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("homeGoalDelta");
	});

	it("passes through non-abstract fields untouched", () => {
		const out = hockeyNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "100",
			conditions: [{ scoreDiff: { $gt: 2 } }, { totalGoals: { $gt: 4 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("scoreDiff");
		expect(conds[1]).toHaveProperty("totalGoals");
	});
});
