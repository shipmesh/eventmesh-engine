import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../../../../db";
import { runMigrations } from "../../../../db/migrate";
import { connectorRules, connectors } from "../../../../db/schema";
import type { CanonicalEvent } from "../../types";
import { MarketPoller, type MarketSnapshot } from "../base";

const TEST_CONNECTOR_ID = "test-poller";

const enqueued: CanonicalEvent[] = [];
const enqueueSpy = async (event: CanonicalEvent) => {
	enqueued.push(event);
};

class TestPoller extends MarketPoller {
	constructor(private snapshots: Record<string, MarketSnapshot | null>) {
		super({ connectorId: TEST_CONNECTOR_ID, enqueue: enqueueSpy });
	}
	setSnapshot(marketId: string, snap: MarketSnapshot | null) {
		this.snapshots[marketId] = snap;
	}
	async fetchSnapshot(marketId: string): Promise<MarketSnapshot | null> {
		return this.snapshots[marketId] ?? null;
	}
}

beforeAll(async () => {
	await runMigrations();
	await db
		.insert(connectors)
		.values({
			id: TEST_CONNECTOR_ID,
			name: "Test Poller",
			type: "polling",
			capabilities: [],
			schema: {},
			filterParams: ["market_id", "window_seconds"],
			eventTypes: ["window_update", "market_resolved"],
			status: "active",
		})
		.onConflictDoNothing();
});

beforeEach(async () => {
	enqueued.length = 0;
	await db
		.delete(connectorRules)
		.where(eq(connectorRules.connectorId, TEST_CONNECTOR_ID));
});

afterEach(async () => {
	await db
		.delete(connectorRules)
		.where(eq(connectorRules.connectorId, TEST_CONNECTOR_ID));
});

async function addRule(filter: Record<string, unknown>) {
	await db.insert(connectorRules).values({
		connectorId: TEST_CONNECTOR_ID,
		filter,
		refCount: 1,
	});
}

describe("MarketPoller", () => {
	it("emits window_update events with computed deltas after two polls", async () => {
		await addRule({ market_id: "M1", window_seconds: 60 });

		const poller = new TestPoller({
			M1: { price: 0.5, volume24h: 1000, resolved: false },
		});

		const t0 = 1_000_000;
		await poller.poll(t0);

		const first = enqueued.find((e) => e.type === "window_update");
		expect(first).toBeDefined();
		// On the first poll there is only one buffered sample, so the fallback to
		// the oldest available sample compares latest against itself: 0% change.
		expect(first?.fields?.priceChangePct).toBe(0);
		expect(first?.fields?.volumeChangePct).toBe(0);

		poller.setSnapshot("M1", {
			price: 0.55,
			volume24h: 1200,
			resolved: false,
		});
		enqueued.length = 0;
		await poller.poll(t0 + 60_000);

		const second = enqueued.find((e) => e.type === "window_update");
		expect(second).toBeDefined();
		expect(second?.fields?.priceChangePct).toBeCloseTo(10, 5);
		expect(second?.fields?.volumeChangePct).toBeCloseTo(20, 5);
		expect(second?.fields?.priceChangePctAbs).toBeCloseTo(10, 5);
		expect(second?.fields?.volumeChangePctAbs).toBeCloseTo(20, 5);
		expect(second?.meta).toEqual({ market_id: "M1", window_seconds: 60 });
	});

	it("falls back to the oldest sample when the window exceeds buffered history", async () => {
		// 10-minute window, but only ~5 minutes of buffered data — should compare
		// against the oldest sample we have rather than returning null.
		await addRule({ market_id: "M_FB", window_seconds: 600 });

		const poller = new TestPoller({
			M_FB: { price: 0.4, volume24h: 1000, resolved: false },
		});

		const t0 = 1_000_000;
		await poller.poll(t0);

		poller.setSnapshot("M_FB", {
			price: 0.5,
			volume24h: 1500,
			resolved: false,
		});
		enqueued.length = 0;
		await poller.poll(t0 + 300_000);

		const update = enqueued.find((e) => e.type === "window_update");
		expect(update).toBeDefined();
		expect(update?.fields?.priceChangePct).toBeCloseTo(25, 5);
		expect(update?.fields?.volumeChangePct).toBeCloseTo(50, 5);
	});

	it("emits market_resolved exactly once across multiple polls", async () => {
		await addRule({ market_id: "M2" });

		const poller = new TestPoller({
			M2: {
				price: 0.99,
				volume24h: 5000,
				resolved: true,
				resolution: { outcome: "Yes", resolvedBy: "uma", finalPrice: 1 },
			},
		});

		await poller.poll(1_000_000);
		await poller.poll(1_060_000);

		const resolved = enqueued.filter((e) => e.type === "market_resolved");
		expect(resolved.length).toBe(1);
		const event = resolved[0];
		expect(event?.meta).toEqual({ market_id: "M2" });
		expect(event?.fields?.outcome).toBe("Yes");
		expect(event?.fields?.resolvedBy).toBe("uma");
		expect(event?.fields?.finalPrice).toBe(1);
	});

	it("does not emit window_update for resolution-only rules (no window_seconds)", async () => {
		await addRule({ market_id: "M3" });

		const poller = new TestPoller({
			M3: { price: 0.4, volume24h: 100, resolved: false },
		});

		await poller.poll(1_000_000);
		const updates = enqueued.filter((e) => e.type === "window_update");
		expect(updates.length).toBe(0);
	});

	it("emits one window_update per (market, window) tuple", async () => {
		await addRule({ market_id: "M4", window_seconds: 60 });
		await addRule({ market_id: "M4", window_seconds: 600 });

		const poller = new TestPoller({
			M4: { price: 0.5, volume24h: 1000, resolved: false },
		});

		await poller.poll(1_000_000);
		const updates = enqueued.filter((e) => e.type === "window_update");
		expect(updates.length).toBe(2);
		const windows = updates.map((e) => e.meta.window_seconds).sort();
		expect(windows).toEqual([60, 600]);
	});

	it("emits market_resolved when a market flips from open to resolved on a later poll", async () => {
		await addRule({ market_id: "M5" });

		const poller = new TestPoller({
			M5: { price: 0.4, volume24h: 100, resolved: false },
		});

		await poller.poll(1_000_000);
		expect(enqueued.filter((e) => e.type === "market_resolved").length).toBe(0);

		poller.setSnapshot("M5", {
			price: 0.99,
			volume24h: 5000,
			resolved: true,
			resolution: { outcome: "Yes", resolvedBy: "uma", finalPrice: 1 },
		});
		await poller.poll(1_060_000);
		await poller.poll(1_120_000);

		const resolved = enqueued.filter((e) => e.type === "market_resolved");
		expect(resolved.length).toBe(1);
		expect(resolved[0]?.fields?.outcome).toBe("Yes");
	});

	it("skips rules with malformed filters without throwing", async () => {
		await db.insert(connectorRules).values([
			{ connectorId: TEST_CONNECTOR_ID, filter: {}, refCount: 1 },
			{
				connectorId: TEST_CONNECTOR_ID,
				filter: { market_id: 42 },
				refCount: 1,
			},
			{
				connectorId: TEST_CONNECTOR_ID,
				filter: { market_id: "M_OK", window_seconds: 60 },
				refCount: 1,
			},
		]);

		const poller = new TestPoller({
			M_OK: { price: 0.3, volume24h: 200, resolved: false },
		});

		await poller.poll(1_000_000);
		const updates = enqueued.filter((e) => e.type === "window_update");
		expect(updates.length).toBe(1);
		expect(updates[0]?.meta.market_id).toBe("M_OK");
	});

	it("ignores rules from other connectors", async () => {
		await db
			.insert(connectors)
			.values({
				id: "other-poller",
				name: "Other",
				type: "polling",
				capabilities: [],
				schema: {},
				filterParams: ["market_id"],
				eventTypes: [],
				status: "active",
			})
			.onConflictDoNothing();
		await db.insert(connectorRules).values({
			connectorId: "other-poller",
			filter: { market_id: "X" },
			refCount: 1,
		});

		const poller = new TestPoller({});
		await poller.poll(1_000_000);
		expect(enqueued.length).toBe(0);

		await db
			.delete(connectorRules)
			.where(eq(connectorRules.connectorId, "other-poller"));
	});
});
