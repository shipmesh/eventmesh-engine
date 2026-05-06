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
import { soccerNormalizer } from "../normalizer";

beforeAll(async () => {
	await runMigrations();
});

describe("ESPN soccer API (real network)", () => {
	it("returns Premier League scoreboard with valid event shape", async () => {
		const events = await fetchScoreboardByLeague("eng.1");
		expect(Array.isArray(events)).toBe(true);
		// EPL nearly always has events on the calendar (past/future), but allow empty if off-season.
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

	it("loads teams for every supported league", async () => {
		for (const league of SUPPORTED_LEAGUES) {
			const teams = await fetchTeamsByLeague(league.slug);
			expect(Array.isArray(teams)).toBe(true);
			// FIFA World Cup team list may be empty between cycles; tolerate it.
			if (league.slug !== "fifa.world") {
				expect(teams.length).toBeGreaterThan(0);
				expect(typeof teams[0]!.id).toBe("string");
				expect(typeof teams[0]!.displayName).toBe("string");
			}
		}
	}, 30_000);
});

describe("isSupportedLeague", () => {
	it("accepts every configured slug and rejects others", () => {
		expect(isSupportedLeague("eng.1")).toBe(true);
		expect(isSupportedLeague("esp.1")).toBe(true);
		expect(isSupportedLeague("usa.1")).toBe(true);
		expect(isSupportedLeague("fifa.world")).toBe(true);
		expect(isSupportedLeague("ger.1")).toBe(false);
		expect(isSupportedLeague("nba")).toBe(false);
	});
});

describe("resolveLeagueSlug (alias resolution)", () => {
	it("resolves friendly names", () => {
		expect(resolveLeagueSlug("Premier League")).toBe("eng.1");
		expect(resolveLeagueSlug("La Liga")).toBe("esp.1");
		expect(resolveLeagueSlug("Serie A")).toBe("ita.1");
		expect(resolveLeagueSlug("Ligue 1")).toBe("fra.1");
		expect(resolveLeagueSlug("MLS")).toBe("usa.1");
		expect(resolveLeagueSlug("Champions League")).toBe("uefa.champions");
		expect(resolveLeagueSlug("World Cup")).toBe("fifa.world");
	});

	it("passes through valid slugs", () => {
		expect(resolveLeagueSlug("eng.1")).toBe("eng.1");
		expect(resolveLeagueSlug("esp.1")).toBe("esp.1");
	});

	it("returns null for unsupported leagues", () => {
		expect(resolveLeagueSlug("Bundesliga")).toBeNull();
		expect(resolveLeagueSlug("ger.1")).toBeNull();
	});
});

describe("teamsCache.resolve (multi-league fuzzy match)", () => {
	it("resolves Real Madrid", async () => {
		// Real Madrid appears in both esp.1 and uefa.champions; either is acceptable.
		const match = await teamsCache.resolve("Real Madrid");
		expect(match).not.toBeNull();
		expect(match!.name.toLowerCase()).toContain("real madrid");
		expect(["esp.1", "uefa.champions"]).toContain(match!.leagueSlug);
	}, 60_000);

	it("narrows to esp.1 when explicitly preferred", async () => {
		const match = await teamsCache.resolve("Real Madrid", "esp.1");
		expect(match).not.toBeNull();
		expect(match!.leagueSlug).toBe("esp.1");
	}, 60_000);

	it("resolves Barcelona", async () => {
		const match = await teamsCache.resolve("Barcelona");
		expect(match).not.toBeNull();
		expect(match!.name.toLowerCase()).toContain("barcelona");
	}, 60_000);

	it("narrows to eng.1 for Manchester City", async () => {
		const match = await teamsCache.resolve("Manchester City", "eng.1");
		expect(match).not.toBeNull();
		expect(match!.leagueSlug).toBe("eng.1");
	}, 60_000);

	it("returns null for a clearly bogus name", async () => {
		const match = await teamsCache.resolve(
			"definitely-not-a-real-soccer-team-zzz-9999",
		);
		expect(match).toBeNull();
	}, 60_000);
});

describe("soccerNormalizer.resolveFilter", () => {
	it("rewrites team to teamIds and stores _teamId in matcherConfig", async () => {
		const result = await soccerNormalizer.resolveFilter({
			team: "Real Madrid",
		});
		expect(result.filter.team).toBeUndefined();
		expect(typeof result.filter.teamIds).toBe("string");
		expect(result.matcherConfig?._teamId).toBe(result.filter.teamIds);
	}, 60_000);

	it("normalizes a friendly league name to a slug", async () => {
		const result = await soccerNormalizer.resolveFilter({
			league: "Premier League",
		});
		expect(result.filter.league).toBe("eng.1");
	});

	it("throws 422 for an unsupported league", async () => {
		try {
			await soccerNormalizer.resolveFilter({ league: "Bundesliga" });
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});

	it("throws 422 when a team cannot be resolved", async () => {
		try {
			await soccerNormalizer.resolveFilter({
				team: "definitely-not-a-real-soccer-team-zzz-9999",
			});
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	}, 60_000);
});

describe("soccerNormalizer.preprocessMatcher (abstract field rewriting)", () => {
	const baseEvent: CanonicalEvent = {
		id: "soccer-1-update",
		connectorId: "soccer",
		type: "score_update",
		timestamp: new Date().toISOString(),
		meta: { teamIds: ["100", "200"] },
		text: null,
		fields: {
			homeTeamId: "100",
			awayTeamId: "200",
			homeScore: 1,
			awayScore: 2,
			homeGoalDelta: 0,
			awayGoalDelta: 1,
			homeDeficit: 1,
			awayDeficit: -1,
		},
	};

	it("rewrites _teamGoalDelta to homeGoalDelta when team is home", () => {
		const out = soccerNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "100",
			conditions: [{ _teamGoalDelta: { $gte: 1 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("homeGoalDelta");
		expect(conds[0]).not.toHaveProperty("_teamGoalDelta");
	});

	it("rewrites _opponentGoalDelta to homeGoalDelta when team is away", () => {
		const out = soccerNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "200",
			conditions: [{ _opponentGoalDelta: { $gte: 1 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("homeGoalDelta");
	});

	it("rewrites _teamDeficit to homeDeficit / awayDeficit by side", () => {
		const homeOut = soccerNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "100",
			conditions: [{ _teamDeficit: { $gt: 1 } }],
		});
		const awayOut = soccerNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "200",
			conditions: [{ _teamDeficit: { $gt: 1 } }],
		});
		expect((homeOut.conditions as Record<string, unknown>[])[0]).toHaveProperty(
			"homeDeficit",
		);
		expect((awayOut.conditions as Record<string, unknown>[])[0]).toHaveProperty(
			"awayDeficit",
		);
	});

	it("passes through non-abstract fields untouched", () => {
		const out = soccerNormalizer.preprocessMatcher(baseEvent, {
			_teamId: "100",
			conditions: [{ scoreDiff: { $gt: 2 } }, { totalGoals: { $gt: 2 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("scoreDiff");
		expect(conds[1]).toHaveProperty("totalGoals");
	});
});
