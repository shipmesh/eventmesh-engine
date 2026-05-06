import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { eq } from "drizzle-orm";
import { app } from "../../app";
import { websocket } from "../index";
import { runMigrations } from "../../db/migrate";
import { runSeed } from "../../db/seed";
import { db } from "../../db";
import { subscriptions } from "../../db/schema";
import { deliver } from "../../engine/delivery";
import { runMatcher } from "../../engine/matcher";
import type { ApiResponse, AccountDto } from "shared";
import type { CanonicalEvent } from "../../connectors/types";
import type { Subscription } from "../../db/schema";

const BASE = "http://localhost";

let server: ReturnType<typeof Bun.serve>;
let serverUrl: string;

beforeAll(async () => {
	await runMigrations();
	await runSeed();

	// Must use real Bun.serve for createBunWebSocket to work
	server = Bun.serve({
		fetch: app.fetch,
		websocket,
		port: 0, // OS-assigned port
	});
	serverUrl = `http://localhost:${server.port}`;
});

afterAll(async () => {
	server.stop(true);
});

async function createAccount(): Promise<AccountDto> {
	const res = await app.request(`${BASE}/auth/login`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"X-Forwarded-For": crypto.randomUUID(),
		},
		body: JSON.stringify({ fingerprint: `test-${crypto.randomUUID()}` }),
	});
	expect(res.status).toBe(201);
	const body = (await res.json()) as ApiResponse<AccountDto>;
	return body.data!;
}

function waitForMessage(ws: WebSocket, timeoutMs = 5000): Promise<unknown> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			reject(new Error("waitForMessage timed out"));
		}, timeoutMs);

		ws.addEventListener(
			"message",
			(evt) => {
				clearTimeout(timer);
				try {
					resolve(JSON.parse(evt.data as string));
				} catch {
					reject(new Error("Failed to parse WS message"));
				}
			},
			{ once: true },
		);
	});
}

function waitForOpen(ws: WebSocket, timeoutMs = 5000): Promise<void> {
	return new Promise((resolve, reject) => {
		if (ws.readyState === WebSocket.OPEN) {
			resolve();
			return;
		}
		const timer = setTimeout(() => {
			reject(new Error("waitForOpen timed out"));
		}, timeoutMs);
		ws.addEventListener(
			"open",
			() => {
				clearTimeout(timer);
				resolve();
			},
			{ once: true },
		);
	});
}

// Open a socket and authenticate via the first message. Resolves once the
// server has replied with `{op:"ready"}`.
async function openAuthedWs(apiKey: string): Promise<WebSocket> {
	const ws = new WebSocket(`${serverUrl.replace("http://", "ws://")}/ws`);
	await waitForOpen(ws);
	const readyPromise = waitForMessage(ws);
	ws.send(JSON.stringify({ op: "auth", key: apiKey }));
	const readyMsg = (await readyPromise) as { op: string };
	if (readyMsg.op !== "ready") {
		throw new Error(`expected ready, got ${readyMsg.op}`);
	}
	return ws;
}

describe("WS ping/pong", () => {
	it("responds with pong when client sends ping", async () => {
		const account = await createAccount();

		const ws = await openAuthedWs(account.apiKey);

		const pongPromise = waitForMessage(ws);
		ws.send(JSON.stringify({ op: "ping" }));
		const pongMsg = (await pongPromise) as { op: string };

		expect(pongMsg.op).toBe("pong");
		ws.close();
	});

	it("subscribe does not resume paused subscriptions", async () => {
		const account = await createAccount();

		// Insert a sub that the system has paused (e.g. after credit exhaustion)
		const [sub] = await db
			.insert(subscriptions)
			.values({
				accountId: account.id,
				rawIntent: "coindesk article published",
				connectors: [{ connector_id: "coindesk", filter: {} }],
				matcher: {
					type: "state_change",
					config: { event_type: "article_published" },
				},
				tags: [],
				deliveryMethod: "websocket",
				status: "paused",
			})
			.returning();

		const ws = await openAuthedWs(account.apiKey);

		const subscribedPromise = waitForMessage(ws);
		ws.send(JSON.stringify({ op: "subscribe", subs: [sub.id] }));
		const subscribedMsg = (await subscribedPromise) as {
			op: string;
			subs: string[];
			skipped: Array<{ id: string; reason: string }>;
		};
		expect(subscribedMsg.op).toBe("subscribed");
		// Paused sub should NOT appear in attached list
		expect(subscribedMsg.subs).not.toContain(sub.id);
		expect(
			subscribedMsg.skipped.some(
				(s) => s.id === sub.id && s.reason === "paused",
			),
		).toBe(true);

		// Sub must still be paused — the WS subscribe must not have resumed it
		const [after] = await db
			.select({ status: subscriptions.status })
			.from(subscriptions)
			.where(eq(subscriptions.id, sub.id));
		expect(after!.status).toBe("paused");

		ws.close();
	});

	it("rejects sockets that don't authenticate with the first message", async () => {
		const ws = new WebSocket(`${serverUrl.replace("http://", "ws://")}/ws`);
		await waitForOpen(ws);

		const closePromise = new Promise<number>((resolve) => {
			ws.addEventListener("close", (evt) => resolve(evt.code), { once: true });
		});
		ws.send(JSON.stringify({ op: "ping" }));
		const code = await closePromise;
		expect(code).toBe(4001);
	});
});

describe("WS delivery integration", () => {
	it("delivers a matched event over WebSocket", async () => {
		const account = await createAccount();

		// Insert subscription directly to bypass LLM compiler (active, with WS delivery)
		const [sub] = await db
			.insert(subscriptions)
			.values({
				accountId: account.id,
				rawIntent: "coindesk news article published",
				connectors: [{ connector_id: "coindesk", filter: {} }],
				matcher: {
					type: "state_change",
					config: { event_type: "article_published" },
				},
				tags: [],
				deliveryMethod: "websocket",
				status: "active",
			})
			.returning();

		// Connect WebSocket and register in wsRegistry
		const ws = await openAuthedWs(account.apiKey);

		// Fire a matching canonical event
		const testEvent: CanonicalEvent = {
			id: `evt-delivery-test-${Date.now()}`,
			connectorId: "coindesk",
			type: "article_published",
			timestamp: new Date().toISOString(),
			meta: {},
			text: "Bitcoin hits new all-time high",
			fields: null,
		};

		// Match and deliver directly (bypasses BullMQ for test reliability)
		const matchResult = runMatcher(testEvent, sub as Subscription, null);
		expect(matchResult?.matched).toBe(true);

		const eventPromise = waitForMessage(ws, 2000); // Longer timeout for batch window
		await deliver(testEvent, sub as Subscription, matchResult!);
		const eventMsg = (await eventPromise) as {
			op: string;
			subscription_id?: string;
			items?: Array<{ subscription_id: string; content: string }>;
			content?: string;
		};

		// Assert WS message (now batched)
		expect(eventMsg.op).toBe("events");
		expect(eventMsg.items).toHaveLength(1);
		expect(eventMsg.items![0].subscription_id).toBe(sub.id);
		expect(eventMsg.items![0].content).toBe("Bitcoin hits new all-time high");

		ws.close();
	});

	it("does not deliver event when event type does not match", async () => {
		const account = await createAccount();

		const [sub] = await db
			.insert(subscriptions)
			.values({
				accountId: account.id,
				rawIntent: "coindesk news article published",
				connectors: [{ connector_id: "coindesk", filter: {} }],
				matcher: {
					type: "state_change",
					config: { event_type: "article_published" },
				},
				tags: [],
				deliveryMethod: "websocket",
				status: "active",
			})
			.returning();

		// Connect WebSocket
		const ws = await openAuthedWs(account.apiKey);

		// Fire a non-matching event (price_update, not article_published)
		const nonMatchingEvent: CanonicalEvent = {
			id: `evt-no-match-${Date.now()}`,
			connectorId: "coindesk",
			type: "price_update",
			timestamp: new Date().toISOString(),
			meta: {},
			text: "Price updated",
			fields: null,
		};

		// Matcher should not match
		const matchResult = runMatcher(nonMatchingEvent, sub as Subscription, null);
		expect(matchResult?.matched ?? false).toBe(false);

		ws.close();
	});

	it("batches multiple events in a single WS message", async () => {
		const account = await createAccount();

		// Insert subscription with WS delivery
		const [sub] = await db
			.insert(subscriptions)
			.values({
				accountId: account.id,
				rawIntent: "coindesk news article published",
				connectors: [{ connector_id: "coindesk", filter: {} }],
				matcher: {
					type: "state_change",
					config: { event_type: "article_published" },
				},
				tags: [],
				deliveryMethod: "websocket",
				status: "active",
			})
			.returning();

		// Connect WebSocket
		const ws = await openAuthedWs(account.apiKey);

		// Fire 3 events rapidly
		const testEvents: CanonicalEvent[] = [];
		for (let i = 0; i < 3; i++) {
			testEvents.push({
				id: `evt-batch-${Date.now()}-${i}`,
				connectorId: "coindesk",
				type: "article_published",
				timestamp: new Date().toISOString(),
				meta: {},
				text: `Bitcoin article ${i}`,
				fields: null,
			});
		}

		// Deliver all 3 events
		const eventPromise = waitForMessage(ws, 2000);
		for (const event of testEvents) {
			const matchResult = runMatcher(event, sub as Subscription, null);
			expect(matchResult?.matched).toBe(true);
			await deliver(event, sub as Subscription, matchResult!);
		}

		// Expect single batched message with 3 items
		const batchMsg = (await eventPromise) as {
			op: string;
			items: Array<{ subscription_id: string; content: string }>;
		};

		expect(batchMsg.op).toBe("events");
		expect(batchMsg.items).toHaveLength(3);
		expect(batchMsg.items[0].content).toBe("Bitcoin article 0");
		expect(batchMsg.items[1].content).toBe("Bitcoin article 1");
		expect(batchMsg.items[2].content).toBe("Bitcoin article 2");

		ws.close();
	});
});
