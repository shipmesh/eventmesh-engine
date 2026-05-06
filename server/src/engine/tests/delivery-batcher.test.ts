import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { WsBatcher, WebhookBatcher } from "../delivery-batcher";
import { wsRegistry } from "../../ws/registry";
import type { WsEventMessage } from "shared";

// Mock WebSocket compatible with WSContext.send()
class MockWebSocket {
	sentMessages: string[] = [];

	send(data: string): void {
		this.sentMessages.push(data);
	}
}

describe("WsBatcher", () => {
	let batcher: WsBatcher;
	let ws: MockWebSocket;

	beforeEach(() => {
		batcher = new WsBatcher(50); // Short window for tests
		ws = new MockWebSocket();
		// Register mock WS in the real registry so the batcher can find it
		wsRegistry.set("account-1", ws as any);
	});

	afterEach(() => {
		wsRegistry.delete("account-1");
		wsRegistry.delete("account-2");
	});

	function createEventPayload(
		id: string,
		deliveriesRemaining: number | null = null,
	): WsEventMessage {
		return {
			op: "event",
			subscription_id: id,
			content: `Event ${id}`,
			sources: [],
			match_type: "state_change",
			similarity: null,
			deliveries_remaining: deliveriesRemaining,
		};
	}

	it("batches multiple items for the same subscription into a single flush", async () => {
		batcher.add("sub-1", "account-1", createEventPayload("sub-1"));
		batcher.add("sub-1", "account-1", createEventPayload("sub-1"));

		// Wait for window to expire (50ms window + margin)
		await Bun.sleep(100);

		expect(ws.sentMessages).toHaveLength(1);
		const msg = JSON.parse(ws.sentMessages[0]);
		expect(msg.op).toBe("events");
		expect(msg.items).toHaveLength(2);
	});

	it("items after the window go into a new batch", async () => {
		batcher.add("sub-1", "account-1", createEventPayload("sub-1"));

		// Wait for first window to expire
		await Bun.sleep(100);

		expect(ws.sentMessages).toHaveLength(1);
		const msg1 = JSON.parse(ws.sentMessages[0]);
		expect(msg1.items).toHaveLength(1);
		expect(msg1.items[0].subscription_id).toBe("sub-1");

		// Add another item — starts a new batch
		batcher.add("sub-1", "account-1", createEventPayload("sub-1"));

		await Bun.sleep(100);

		expect(ws.sentMessages).toHaveLength(2);
		const msg2 = JSON.parse(ws.sentMessages[1]);
		expect(msg2.items).toHaveLength(1);
	});

	it("flushes immediately when hard cap (100 items) is reached", () => {
		for (let i = 0; i < 100; i++) {
			batcher.add("sub-1", "account-1", createEventPayload("sub-1"));
		}

		// Should have flushed immediately — no need to wait
		expect(ws.sentMessages).toHaveLength(1);
		const msg = JSON.parse(ws.sentMessages[0]);
		expect(msg.op).toBe("events");
		expect(msg.items).toHaveLength(100);
	});

	it("uses minimum deliveries_remaining across all items in batch", async () => {
		batcher.add("sub-1", "account-1", createEventPayload("sub-1", 9));
		batcher.add("sub-1", "account-1", createEventPayload("sub-1", 8));
		batcher.add("sub-1", "account-1", createEventPayload("sub-1", 7));

		await Bun.sleep(100);

		const msg = JSON.parse(ws.sentMessages[0]);
		expect(msg.deliveries_remaining).toBe(7);
	});

	it("emits null deliveries_remaining when subscription has no limit", async () => {
		batcher.add("sub-1", "account-1", createEventPayload("sub-1", null));
		batcher.add("sub-1", "account-1", createEventPayload("sub-1", null));

		await Bun.sleep(100);

		const msg = JSON.parse(ws.sentMessages[0]);
		expect(msg.deliveries_remaining).toBe(null);
	});

	it("batches different subscriptions independently", async () => {
		batcher.add("sub-1", "account-1", createEventPayload("sub-1"));
		batcher.add("sub-2", "account-1", createEventPayload("sub-2"));

		await Bun.sleep(100);

		// Two separate flushes, one per subscription
		expect(ws.sentMessages).toHaveLength(2);

		const msg1 = JSON.parse(ws.sentMessages[0]);
		const msg2 = JSON.parse(ws.sentMessages[1]);

		expect(msg1.items[0].subscription_id).toBe("sub-1");
		expect(msg2.items[0].subscription_id).toBe("sub-2");
	});

	it("routes subscriptions to correct account WS connections", async () => {
		const ws2 = new MockWebSocket();
		wsRegistry.set("account-2", ws2 as any);

		batcher.add("sub-1", "account-1", createEventPayload("sub-1"));
		batcher.add("sub-2", "account-2", createEventPayload("sub-2"));

		await Bun.sleep(100);

		expect(ws.sentMessages).toHaveLength(1);
		expect(ws2.sentMessages).toHaveLength(1);

		const msg1 = JSON.parse(ws.sentMessages[0]);
		const msg2 = JSON.parse(ws2.sentMessages[0]);

		expect(msg1.items[0].subscription_id).toBe("sub-1");
		expect(msg2.items[0].subscription_id).toBe("sub-2");
	});

	it("handles missing WS gracefully (no error thrown)", async () => {
		wsRegistry.delete("account-1"); // Remove WS

		// Should not throw
		expect(() => {
			batcher.add("sub-1", "account-1", createEventPayload("sub-1"));
		}).not.toThrow();

		// Wait for flush — should complete without error
		await Bun.sleep(100);
	});
});

describe("WebhookBatcher", () => {
	let batcher: WebhookBatcher;
	let webhookCalls: Array<{
		endpoint: string;
		body: unknown;
		apiKey: string;
	}>;

	beforeEach(() => {
		webhookCalls = [];
		batcher = new WebhookBatcher(
			50,
			async (endpoint: string, payload: unknown, apiKey: string) => {
				webhookCalls.push({
					endpoint,
					body: payload,
					apiKey,
				});
			},
		);
	});

	function createEventPayload(
		id: string,
		deliveriesRemaining: number | null = null,
	): WsEventMessage {
		return {
			op: "event",
			subscription_id: id,
			content: `Event ${id}`,
			sources: [],
			match_type: "state_change",
			similarity: null,
			deliveries_remaining: deliveriesRemaining,
		};
	}

	it("resolves promise on successful batch delivery", async () => {
		const promise = batcher.add(
			"sub-1",
			"https://webhook.example.com/events",
			"test-api-key",
			createEventPayload("sub-1"),
		);

		const resolved = await Promise.race([
			promise.then(() => true),
			Bun.sleep(200).then(() => false),
		]);

		expect(resolved).toBe(true);
		expect(webhookCalls).toHaveLength(1);
	});

	it("batches multiple items for the same subscription into a single POST", async () => {
		const p1 = batcher.add(
			"sub-1",
			"https://webhook.example.com/events",
			"test-api-key",
			createEventPayload("sub-1"),
		);
		const p2 = batcher.add(
			"sub-1",
			"https://webhook.example.com/events",
			"test-api-key",
			createEventPayload("sub-1"),
		);

		await Promise.all([p1, p2]);

		expect(webhookCalls).toHaveLength(1);
		const body = webhookCalls[0].body as { op: string; items: unknown[] };
		expect(body.op).toBe("events");
		expect(body.items).toHaveLength(2);
	});

	it("batches different subscriptions independently", async () => {
		const p1 = batcher.add(
			"sub-1",
			"https://webhook1.example.com/events",
			"key1",
			createEventPayload("sub-1"),
		);
		const p2 = batcher.add(
			"sub-2",
			"https://webhook2.example.com/events",
			"key2",
			createEventPayload("sub-2"),
		);

		await Promise.all([p1, p2]);

		expect(webhookCalls).toHaveLength(2);
		expect(webhookCalls[0].endpoint).toBe(
			"https://webhook1.example.com/events",
		);
		expect(webhookCalls[1].endpoint).toBe(
			"https://webhook2.example.com/events",
		);
	});

	it("rejects all promises in batch on webhook failure", async () => {
		batcher = new WebhookBatcher(50, async () => {
			throw new Error("Webhook returned 500");
		});

		const p1 = batcher.add(
			"sub-1",
			"https://webhook.example.com/events",
			"test-api-key",
			createEventPayload("sub-1"),
		);
		const p2 = batcher.add(
			"sub-1",
			"https://webhook.example.com/events",
			"test-api-key",
			createEventPayload("sub-1"),
		);

		const results = await Promise.allSettled([p1, p2]);

		expect(results[0].status).toBe("rejected");
		expect(results[1].status).toBe("rejected");
		expect((results[0] as PromiseRejectedResult).reason.message).toContain(
			"500",
		);
	});

	it("flushes immediately when hard cap (100 items) is reached", async () => {
		const promises: Promise<void>[] = [];

		for (let i = 0; i < 100; i++) {
			promises.push(
				batcher.add(
					"sub-1",
					"https://webhook.example.com/events",
					"test-api-key",
					createEventPayload("sub-1"),
				),
			);
		}

		// Should have flushed immediately — fetch called before awaiting
		expect(webhookCalls).toHaveLength(1);
		const body = webhookCalls[0].body as { items: unknown[] };
		expect(body.items).toHaveLength(100);

		await Promise.all(promises);
	});

	it("sends batch format with op: events and correct Authorization header", async () => {
		await batcher.add(
			"sub-1",
			"https://webhook.example.com/events",
			"test-api-key",
			createEventPayload("sub-1"),
		);

		const body = webhookCalls[0].body as { op: string };
		expect(body.op).toBe("events");
		expect(webhookCalls[0].apiKey).toBe("test-api-key");
	});

	it("uses minimum deliveries_remaining across batch items", async () => {
		const p1 = batcher.add(
			"sub-1",
			"https://webhook.example.com/events",
			"key",
			createEventPayload("sub-1", 5),
		);
		const p2 = batcher.add(
			"sub-1",
			"https://webhook.example.com/events",
			"key",
			createEventPayload("sub-1", 4),
		);
		const p3 = batcher.add(
			"sub-1",
			"https://webhook.example.com/events",
			"key",
			createEventPayload("sub-1", 3),
		);

		await Promise.all([p1, p2, p3]);

		const body = webhookCalls[0].body as {
			deliveries_remaining: number | null;
		};
		expect(body.deliveries_remaining).toBe(3);
	});

	it("emits null batch deliveries_remaining when items are unlimited", async () => {
		await batcher.add(
			"sub-1",
			"https://webhook.example.com/events",
			"key",
			createEventPayload("sub-1", null),
		);

		const body = webhookCalls[0].body as {
			deliveries_remaining: number | null;
		};
		expect(body.deliveries_remaining).toBe(null);
	});
});
