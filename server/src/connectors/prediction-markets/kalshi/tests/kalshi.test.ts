import { beforeAll, describe, expect, it } from "bun:test";
import { HTTPException } from "hono/http-exception";
import { runMigrations } from "../../../../db/migrate";
import { fetchKalshiMarket, snapshotFromKalshiMarket } from "../client";
import { kalshiValidator } from "../validator";

beforeAll(async () => {
	await runMigrations();
});

describe("snapshotFromKalshiMarket", () => {
	it("uses last_price_dollars when available", () => {
		const snap = snapshotFromKalshiMarket({
			ticker: "T",
			status: "active",
			last_price_dollars: "0.42",
			yes_bid_dollars: "0.40",
			yes_ask_dollars: "0.44",
			volume_24h_fp: "1234",
		});
		expect(snap?.price).toBeCloseTo(0.42, 5);
		expect(snap?.volume24h).toBeCloseTo(1234, 5);
		expect(snap?.resolved).toBe(false);
	});

	it("falls back to bid/ask midpoint when last_price is null", () => {
		const snap = snapshotFromKalshiMarket({
			ticker: "T",
			status: "active",
			last_price_dollars: null,
			yes_bid_dollars: "0.40",
			yes_ask_dollars: "0.44",
		});
		expect(snap?.price).toBeCloseTo(0.42, 5);
	});

	it("flags resolution for finalized status and reports result", () => {
		const snap = snapshotFromKalshiMarket({
			ticker: "T",
			status: "finalized",
			result: "yes",
			settlement_value_dollars: "1.00",
		});
		expect(snap?.resolved).toBe(true);
		expect(snap?.resolution?.outcome).toBe("yes");
		expect(snap?.resolution?.finalPrice).toBe(1);
	});

	it("flags resolution for determined status", () => {
		const snap = snapshotFromKalshiMarket({
			ticker: "T",
			status: "determined",
			result: "no",
		});
		expect(snap?.resolved).toBe(true);
		expect(snap?.resolution?.outcome).toBe("no");
	});

	it("does not flag resolution while market is closed but not yet determined", () => {
		const snap = snapshotFromKalshiMarket({
			ticker: "T",
			status: "closed",
			last_price_dollars: "0.5",
		});
		expect(snap?.resolved).toBe(false);
	});
});

describe("kalshiValidator", () => {
	it("rejects ticker with invalid characters", async () => {
		try {
			await kalshiValidator.validateFilter({ market_id: "lower-case" });
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});

	it("rejects window_seconds above 3600", async () => {
		try {
			await kalshiValidator.validateFilter({
				market_id: "FOO-BAR",
				window_seconds: 7200,
			});
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});

	it("rejects missing market_id", async () => {
		try {
			await kalshiValidator.validateFilter({});
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});
});

describe("fetchKalshiMarket (real API)", () => {
	it("returns null for a ticker that does not exist", async () => {
		const market = await fetchKalshiMarket(
			"DEFINITELY-NOT-A-REAL-KALSHI-TICKER-XYZ-9999",
		);
		expect(market).toBeNull();
	});
});
