import { describe, it, expect } from "bun:test";
import { runMatcher } from "../matcher";
import type { CanonicalEvent } from "../../connectors/types";
import type { Subscription } from "../../db/schema";

function makeEvent(overrides: Partial<CanonicalEvent> = {}): CanonicalEvent {
	return {
		id: "evt-1",
		connectorId: "polymarket",
		type: "price_change",
		timestamp: new Date().toISOString(),
		meta: { market_id: "mkt-1" },
		text: "price changed",
		fields: { price: 0.75, size: 100, outcome: "YES", market_id: "mkt-1" },
		...overrides,
	};
}

function makeSub(
	matcher: { type: string; config: Record<string, unknown> },
	extra: Partial<Subscription> = {},
): Subscription {
	return {
		id: "sub-1",
		accountId: "acc-1",
		rawIntent: "test",
		connectors: [{ connector_id: "polymarket", filter: {} }],
		matcher,
		tags: [],
		sensitivity: null,
		limit: null,
		deliveryCount: 0,
		deliveryMethod: "websocket",
		deliveryEndpoint: null,
		embedding: null,
		status: "active",
		createdAt: new Date(),
		...extra,
	} as unknown as Subscription;
}

describe("runMatcher — state_change", () => {
	it("matches when event.type equals matcher config event_type", () => {
		const event = makeEvent({ type: "price_change" });
		const sub = makeSub({
			type: "state_change",
			config: { event_type: "price_change" },
		});
		const result = runMatcher(event, sub);
		expect(result).not.toBeNull();
		expect(result!.matched).toBe(true);
		expect(result!.type).toBe("state_change");
		expect(result!.similarity).toBeNull();
	});

	it("does not match when event.type differs", () => {
		const event = makeEvent({ type: "trade" });
		const sub = makeSub({
			type: "state_change",
			config: { event_type: "price_change" },
		});
		const result = runMatcher(event, sub);
		expect(result).not.toBeNull();
		expect(result!.matched).toBe(false);
	});

	it("returns null when event_type config is missing", () => {
		const event = makeEvent({ type: "trade" });
		const sub = makeSub({ type: "state_change", config: {} });
		const result = runMatcher(event, sub);
		expect(result).toBeNull();
	});
});

describe("runMatcher — structured", () => {
	// Conditions use MongoDB-style format: { field: { $op: value } }
	it("matches > condition", () => {
		const event = makeEvent({ fields: { price: 0.8 } });
		const sub = makeSub({
			type: "structured",
			config: { conditions: [{ price: { $gt: 0.7 } }] },
		});
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});

	it("fails > condition when not greater", () => {
		const event = makeEvent({ fields: { price: 0.6 } });
		const sub = makeSub({
			type: "structured",
			config: { conditions: [{ price: { $gt: 0.7 } }] },
		});
		expect(runMatcher(event, sub)!.matched).toBe(false);
	});

	it("matches < condition", () => {
		const event = makeEvent({ fields: { price: 0.5 } });
		const sub = makeSub({
			type: "structured",
			config: { conditions: [{ price: { $lt: 0.7 } }] },
		});
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});

	it("matches >= condition (equal)", () => {
		const event = makeEvent({ fields: { price: 0.7 } });
		const sub = makeSub({
			type: "structured",
			config: { conditions: [{ price: { $gte: 0.7 } }] },
		});
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});

	it("matches <= condition", () => {
		const event = makeEvent({ fields: { price: 0.7 } });
		const sub = makeSub({
			type: "structured",
			config: { conditions: [{ price: { $lte: 0.8 } }] },
		});
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});

	it("matches == condition", () => {
		const event = makeEvent({ fields: { price: 0.72 } });
		const sub = makeSub({
			type: "structured",
			config: { conditions: [{ price: { $eq: 0.72 } }] },
		});
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});

	it("matches != condition", () => {
		const event = makeEvent({ fields: { price: 0.5 } });
		const sub = makeSub({
			type: "structured",
			config: { conditions: [{ price: { $ne: 0.72 } }] },
		});
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});

	it("fails != when equal", () => {
		const event = makeEvent({ fields: { price: 0.72 } });
		const sub = makeSub({
			type: "structured",
			config: { conditions: [{ price: { $ne: 0.72 } }] },
		});
		expect(runMatcher(event, sub)!.matched).toBe(false);
	});

	it("matches direct equality shorthand", () => {
		const event = makeEvent({ fields: { price: 100 } });
		const sub = makeSub({
			type: "structured",
			config: { conditions: [{ price: 100 }] },
		});
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});

	it("returns false when fields is null", () => {
		const event = makeEvent({ fields: null });
		const sub = makeSub({
			type: "structured",
			config: { conditions: [{ price: { $gt: 0.5 } }] },
		});
		const result = runMatcher(event, sub);
		expect(result!.matched).toBe(false);
	});

	it("returns null when conditions list is empty", () => {
		const event = makeEvent();
		const sub = makeSub({ type: "structured", config: { conditions: [] } });
		expect(runMatcher(event, sub)).toBeNull();
	});

	it("all conditions must match (AND logic)", () => {
		const event = makeEvent({ fields: { price: 0.8, size: 50 } });
		const sub = makeSub({
			type: "structured",
			config: {
				conditions: [
					{ price: { $gt: 0.7 } },
					{ size: { $gt: 100 } }, // fails
				],
			},
		});
		expect(runMatcher(event, sub)!.matched).toBe(false);
	});
});

describe("runMatcher — structured $or", () => {
	it("matches when first $or branch matches (fromAddress)", () => {
		const event = makeEvent({
			fields: { fromAddress: "0xabc", toAddress: "0xdef", value: 1 },
		});
		const sub = makeSub({
			type: "structured",
			config: {
				conditions: [
					{
						$or: [
							{ fromAddress: { $eq: "0xabc" } },
							{ toAddress: { $eq: "0xabc" } },
						],
					},
				],
			},
		});
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});

	it("matches when second $or branch matches (toAddress)", () => {
		const event = makeEvent({
			fields: { fromAddress: "0xdef", toAddress: "0xabc", value: 1 },
		});
		const sub = makeSub({
			type: "structured",
			config: {
				conditions: [
					{
						$or: [
							{ fromAddress: { $eq: "0xabc" } },
							{ toAddress: { $eq: "0xabc" } },
						],
					},
				],
			},
		});
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});

	it("does not match when no $or branch matches", () => {
		const event = makeEvent({
			fields: { fromAddress: "0xdef", toAddress: "0xghi", value: 1 },
		});
		const sub = makeSub({
			type: "structured",
			config: {
				conditions: [
					{
						$or: [
							{ fromAddress: { $eq: "0xabc" } },
							{ toAddress: { $eq: "0xabc" } },
						],
					},
				],
			},
		});
		expect(runMatcher(event, sub)!.matched).toBe(false);
	});

	it("$or combined with AND condition — both must hold", () => {
		const event = makeEvent({
			fields: {
				fromAddress: "0xabc",
				toAddress: "0xdef",
				contractAddress: "0xusdc",
			},
		});
		const sub = makeSub({
			type: "structured",
			config: {
				conditions: [
					{
						$or: [
							{ fromAddress: { $eq: "0xabc" } },
							{ toAddress: { $eq: "0xabc" } },
						],
					},
					{ contractAddress: { $eq: "0xusdc" } },
				],
			},
		});
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});

	it("$or matches but AND condition fails — overall false", () => {
		const event = makeEvent({
			fields: {
				fromAddress: "0xabc",
				toAddress: "0xdef",
				contractAddress: "0xdai",
			},
		});
		const sub = makeSub({
			type: "structured",
			config: {
				conditions: [
					{
						$or: [
							{ fromAddress: { $eq: "0xabc" } },
							{ toAddress: { $eq: "0xabc" } },
						],
					},
					{ contractAddress: { $eq: "0xusdc" } },
				],
			},
		});
		expect(runMatcher(event, sub)!.matched).toBe(false);
	});

	it("$or with numeric operators", () => {
		const event = makeEvent({
			fields: { price: 50, volume: 200 },
		});
		const sub = makeSub({
			type: "structured",
			config: {
				conditions: [
					{
						$or: [{ price: { $gt: 100 } }, { volume: { $gt: 150 } }],
					},
				],
			},
		});
		// price 50 > 100 is false, but volume 200 > 150 is true
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});

	it("conditions without $or still work (backward compat)", () => {
		const event = makeEvent({ fields: { price: 0.8, size: 200 } });
		const sub = makeSub({
			type: "structured",
			config: {
				conditions: [{ price: { $gt: 0.7 } }, { size: { $gte: 100 } }],
			},
		});
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});

	it("$or with direct equality shorthand inside branches", () => {
		const event = makeEvent({
			fields: { fromAddress: "0xdef", toAddress: "0xabc" },
		});
		const sub = makeSub({
			type: "structured",
			config: {
				conditions: [
					{
						$or: [{ fromAddress: "0xabc" }, { toAddress: "0xabc" }],
					},
				],
			},
		});
		expect(runMatcher(event, sub)!.matched).toBe(true);
	});
});

describe("runMatcher — unknown type", () => {
	it("returns null for unknown matcher type", () => {
		const event = makeEvent();
		const sub = makeSub({ type: "unknown_type", config: {} });
		expect(runMatcher(event, sub)).toBeNull();
	});
});

describe("runMatcher — semantic", () => {
	// Use hand-crafted unit vectors — no OpenAI call needed to test matcher logic
	const vecA = [1, 0, 0];
	const vecB = [1, 0, 0]; // identical → similarity = 1.0
	const vecC = [0, 1, 0]; // orthogonal → similarity = 0.0

	it("matches when cosine similarity meets threshold", () => {
		const event = makeEvent({ text: "bitcoin news", fields: null });
		const sub = makeSub({ type: "semantic", config: {} }, {
			embedding: vecB,
			sensitivity: 0.45,
		} as Partial<Subscription>);
		const result = runMatcher(event, sub, vecA);
		expect(result).not.toBeNull();
		expect(result!.type).toBe("semantic");
		expect(typeof result!.similarity).toBe("number");
		expect(result!.similarity).toBeCloseTo(1.0, 5);
		expect(result!.matched).toBe(true);
	});

	it("does not match when cosine similarity is below threshold", () => {
		const event = makeEvent({ text: "bitcoin news", fields: null });
		const sub = makeSub({ type: "semantic", config: {} }, {
			embedding: vecC,
			sensitivity: 0.45,
		} as Partial<Subscription>);
		const result = runMatcher(event, sub, vecA);
		expect(result).not.toBeNull();
		expect(result!.matched).toBe(false);
		expect(result!.similarity).toBeCloseTo(0.0, 5);
	});

	it("returns null when no eventEmbedding is provided", () => {
		const event = makeEvent({ text: "bitcoin news" });
		const sub = makeSub({ type: "semantic", config: {} }, {
			embedding: vecA,
		} as Partial<Subscription>);
		expect(runMatcher(event, sub)).toBeNull();
	});

	it("returns null when subscription has no embedding", () => {
		const event = makeEvent({ text: "bitcoin news" });
		const sub = makeSub({ type: "semantic", config: {} });
		expect(runMatcher(event, sub, vecA)).toBeNull();
	});
});
