import { beforeAll, describe, expect, it } from "bun:test";
import { HTTPException } from "hono/http-exception";
import { runMigrations } from "../../../../db/migrate";
import { fetchPolymarketMarket, snapshotFromGammaMarket } from "../client";
import { polymarketValidator } from "../validator";

beforeAll(async () => {
	await runMigrations();
});

describe("snapshotFromGammaMarket", () => {
	it("parses YES price, volume24h, and resolution=false on an open market", () => {
		const snap = snapshotFromGammaMarket({
			id: "1",
			outcomes: '["Yes","No"]',
			outcomePrices: '["0.62","0.38"]',
			volume24hr: 12345.6,
			closed: false,
		});
		expect(snap?.price).toBeCloseTo(0.62, 5);
		expect(snap?.volume24h).toBeCloseTo(12345.6, 5);
		expect(snap?.resolved).toBe(false);
		expect(snap?.resolution).toBeUndefined();
	});

	it("does not flag resolution on closed alone — waits for UMA settlement", () => {
		const snap = snapshotFromGammaMarket({
			id: "1",
			outcomes: '["Yes","No"]',
			outcomePrices: '["0","1"]',
			volume24hr: 0,
			closed: true,
		});
		expect(snap?.resolved).toBe(false);
		expect(snap?.resolution).toBeUndefined();
	});

	it("flags resolution when umaResolutionStatus=resolved and reports the winning outcome", () => {
		const snap = snapshotFromGammaMarket({
			id: "1",
			outcomes: '["Yes","No"]',
			outcomePrices: '["0","1"]',
			volume24hr: 0,
			closed: true,
			umaResolutionStatus: "resolved",
			resolvedBy: "0xabc",
		});
		expect(snap?.resolved).toBe(true);
		expect(snap?.resolution?.outcome).toBe("No");
		expect(snap?.resolution?.resolvedBy).toBe("0xabc");
	});

	it("flags resolution when umaResolutionStatus=resolved", () => {
		const snap = snapshotFromGammaMarket({
			id: "1",
			outcomes: '["Yes","No"]',
			outcomePrices: '["1","0"]',
			closed: false,
			umaResolutionStatus: "resolved",
		});
		expect(snap?.resolved).toBe(true);
		expect(snap?.resolution?.outcome).toBe("Yes");
	});

	it("returns null price when outcomePrices is missing/malformed", () => {
		const snap = snapshotFromGammaMarket({ id: "1" });
		expect(snap?.price).toBeNull();
		expect(snap?.volume24h).toBeNull();
	});
});

describe("polymarketValidator", () => {
	it("rejects market_id with uppercase or invalid characters", async () => {
		try {
			await polymarketValidator.validateFilter({ market_id: "Will-It-Rain" });
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});

	it("rejects out-of-range window_seconds", async () => {
		try {
			await polymarketValidator.validateFilter({
				market_id: "some-slug",
				window_seconds: 30,
			});
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});

	it("rejects missing market_id", async () => {
		try {
			await polymarketValidator.validateFilter({});
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});
});

describe("fetchPolymarketMarket (real API)", () => {
	it("returns null for a slug that does not exist", async () => {
		const market = await fetchPolymarketMarket(
			"definitely-not-a-real-polymarket-slug-xyz-9999",
		);
		expect(market).toBeNull();
	});
});
