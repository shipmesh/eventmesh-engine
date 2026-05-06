import { beforeAll, describe, expect, it } from "bun:test";
import { HTTPException } from "hono/http-exception";
import { runMigrations } from "../../../../db/migrate";
import type { CanonicalEvent } from "../../types";
import {
	fetchScoreboardByLeague,
	isSupportedLeague,
	SUPPORTED_LEAGUES,
} from "../api";
import {
	athletesCache,
	normalizeTournamentQuery,
	resolveLeagueSlug,
} from "../cache";
import { tennisNormalizer } from "../normalizer";
import type { EspnTennisEvent } from "../types";

beforeAll(async () => {
	await runMigrations();
});

describe("ESPN tennis API (real network)", () => {
	it("returns ATP scoreboard with valid event shape", async () => {
		const events = await fetchScoreboardByLeague("atp");
		expect(Array.isArray(events)).toBe(true);
		// Off-season weeks may have no events; tolerate empty.
		if (events.length > 0) {
			const first = events[0]!;
			expect(typeof first.id).toBe("string");
			expect(typeof first.name).toBe("string");
			expect(Array.isArray(first.groupings)).toBe(true);
			// Find a singles competition; competitors should have `athlete` (not `team`).
			const singles = first.groupings.find(
				(g) => g.grouping.slug === "mens-singles",
			);
			if (singles && singles.competitions.length > 0) {
				const comp = singles.competitions[0]!;
				expect(comp.competitors.length).toBe(2);
				const homeAway = comp.competitors.map((c) => c.homeAway).sort();
				expect(homeAway).toEqual(["away", "home"]);
				expect(comp.competitors[0]!.athlete).toBeDefined();
				expect(typeof comp.competitors[0]!.athlete.displayName).toBe("string");
			}
		}
	}, 30_000);

	it("returns WTA scoreboard with valid event shape", async () => {
		const events = await fetchScoreboardByLeague("wta");
		expect(Array.isArray(events)).toBe(true);
		if (events.length > 0) {
			const first = events[0]!;
			expect(typeof first.name).toBe("string");
		}
	}, 30_000);
});

describe("isSupportedLeague", () => {
	it("accepts atp/wta and rejects others", () => {
		expect(isSupportedLeague("atp")).toBe(true);
		expect(isSupportedLeague("wta")).toBe(true);
		expect(isSupportedLeague("itf")).toBe(false);
		expect(isSupportedLeague("nba")).toBe(false);
	});
});

describe("resolveLeagueSlug (alias resolution)", () => {
	it("resolves friendly names", () => {
		expect(resolveLeagueSlug("ATP")).toBe("atp");
		expect(resolveLeagueSlug("WTA")).toBe("wta");
		expect(resolveLeagueSlug("ATP Tour")).toBe("atp");
		expect(resolveLeagueSlug("WTA Tour")).toBe("wta");
		expect(resolveLeagueSlug("men")).toBe("atp");
		expect(resolveLeagueSlug("women")).toBe("wta");
	});

	it("passes through valid slugs", () => {
		expect(resolveLeagueSlug("atp")).toBe("atp");
		expect(resolveLeagueSlug("wta")).toBe("wta");
	});

	it("returns null for unsupported tours", () => {
		expect(resolveLeagueSlug("ITF")).toBeNull();
		expect(resolveLeagueSlug("Challenger")).toBeNull();
	});
});

describe("normalizeTournamentQuery", () => {
	it("maps French Open to Roland Garros", () => {
		expect(normalizeTournamentQuery("French Open")).toBe("roland garros");
		expect(normalizeTournamentQuery("french open")).toBe("roland garros");
	});

	it("lowercases other tournament names", () => {
		expect(normalizeTournamentQuery("Wimbledon")).toBe("wimbledon");
		expect(normalizeTournamentQuery("US Open")).toBe("us open");
	});
});

describe("athletesCache (lazy resolution from scoreboard)", () => {
	it("populates from scoreboard events and resolves a player", async () => {
		// Pull both tours and feed the cache like the connector poll would.
		const atpEvents = await fetchScoreboardByLeague("atp");
		const wtaEvents = await fetchScoreboardByLeague("wta");
		athletesCache.updateFromEvents([
			...atpEvents.map((event) => ({ event, leagueSlug: "atp" })),
			...wtaEvents.map((event) => ({ event, leagueSlug: "wta" })),
		]);

		// Cache may be empty if both tours have nothing scheduled today —
		// only assert behavior if there's data.
		if (athletesCache.size() === 0) return;

		// Pick the first athlete out of the live data and round-trip resolve it.
		const firstEvent = (atpEvents[0] ?? wtaEvents[0]) as
			| EspnTennisEvent
			| undefined;
		const competitor = firstEvent?.groupings
			.flatMap((g) => g.competitions)
			.flatMap((c) => c.competitors)[0];
		if (!competitor) return;

		const match = await athletesCache.resolve(competitor.athlete.displayName);
		expect(match).not.toBeNull();
		expect(match!.id).toBe(competitor.id);
	}, 60_000);

	it("returns null for a clearly bogus name", async () => {
		const match = await athletesCache.resolve(
			"definitely-not-a-real-tennis-player-zzz-9999",
		);
		expect(match).toBeNull();
	}, 60_000);
});

describe("tennisNormalizer.resolveFilter", () => {
	it("normalizes a friendly league name to a slug", async () => {
		const result = await tennisNormalizer.resolveFilter({ league: "ATP" });
		expect(result.filter.league).toBe("atp");
	});

	it("normalizes French Open → roland garros in tournament", async () => {
		const result = await tennisNormalizer.resolveFilter({
			tournament: "French Open",
		});
		expect(result.filter.tournament).toBe("roland garros");
	});

	it("throws 422 for an unsupported league", async () => {
		try {
			await tennisNormalizer.resolveFilter({ league: "ITF" });
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});

	it("throws 422 when a player cannot be resolved", async () => {
		try {
			await tennisNormalizer.resolveFilter({
				player: "definitely-not-a-real-tennis-player-zzz-9999",
			});
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});
});

describe("tennisNormalizer.preprocessMatcher (player-relative rewriting)", () => {
	const baseEvent: CanonicalEvent = {
		id: "tennis-1-update",
		connectorId: "tennis",
		type: "score_update",
		timestamp: new Date().toISOString(),
		meta: { playerIds: ["100", "200"] },
		text: null,
		fields: {
			homePlayerId: "100",
			awayPlayerId: "200",
			homeSetsWon: 1,
			awaySetsWon: 2,
			homeGamesInSet: 3,
			awayGamesInSet: 4,
			homeSetDelta: 0,
			awaySetDelta: 1,
			homeDeficit: 1,
			awayDeficit: -1,
		},
	};

	it("rewrites _playerSetDelta to homeSetDelta when player is home", () => {
		const out = tennisNormalizer.preprocessMatcher(baseEvent, {
			_playerId: "100",
			conditions: [{ _playerSetDelta: { $gte: 1 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("homeSetDelta");
		expect(conds[0]).not.toHaveProperty("_playerSetDelta");
	});

	it("rewrites _opponentSetDelta to homeSetDelta when player is away", () => {
		const out = tennisNormalizer.preprocessMatcher(baseEvent, {
			_playerId: "200",
			conditions: [{ _opponentSetDelta: { $gte: 1 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("homeSetDelta");
	});

	it("rewrites _playerSetDeficit to home/away deficit by side", () => {
		const homeOut = tennisNormalizer.preprocessMatcher(baseEvent, {
			_playerId: "100",
			conditions: [{ _playerSetDeficit: { $gte: 1 } }],
		});
		const awayOut = tennisNormalizer.preprocessMatcher(baseEvent, {
			_playerId: "200",
			conditions: [{ _playerSetDeficit: { $gte: 1 } }],
		});
		expect((homeOut.conditions as Record<string, unknown>[])[0]).toHaveProperty(
			"homeDeficit",
		);
		expect((awayOut.conditions as Record<string, unknown>[])[0]).toHaveProperty(
			"awayDeficit",
		);
	});

	it("passes through non-abstract fields untouched", () => {
		const out = tennisNormalizer.preprocessMatcher(baseEvent, {
			_playerId: "100",
			conditions: [{ scoreDiff: { $gt: 1 } }, { currentSet: { $gte: 3 } }],
		});
		const conds = out.conditions as Record<string, unknown>[];
		expect(conds[0]).toHaveProperty("scoreDiff");
		expect(conds[1]).toHaveProperty("currentSet");
	});
});

describe("SUPPORTED_LEAGUES configuration", () => {
	it("declares atp and wta with singles grouping slugs", () => {
		const slugs = SUPPORTED_LEAGUES.map((l) => l.slug);
		expect(slugs).toContain("atp");
		expect(slugs).toContain("wta");
		const atp = SUPPORTED_LEAGUES.find((l) => l.slug === "atp")!;
		const wta = SUPPORTED_LEAGUES.find((l) => l.slug === "wta")!;
		expect(atp.singlesGroupingSlug).toBe("mens-singles");
		expect(wta.singlesGroupingSlug).toBe("womens-singles");
	});
});
