import { describe, it, expect, beforeAll, mock } from "bun:test";

// Mock LLM calls — these tests verify route CRUD logic, not compiler quality
mock.module("../compiler", () => ({
	compile: async () => ({
		compiled: {
			connectors: [
				{
					connector_id: "weather",
					filter: {
						city: "Paris",
						latitude: 48.8566,
						longitude: 2.3522,
						units: "metric",
					},
				},
			],
			matcher: {
				type: "state_change",
				config: { event_type: "weather_update" },
			},
			tags: [],
			sensitivity: 0.45,
		},
		embedding: null,
	}),
}));

mock.module("../../../lib/embeddings", () => ({
	embedText: async () => Array(1536).fill(0),
	cosineSimilarity: (a: number[], b: number[]) => {
		let dot = 0;
		for (let i = 0; i < a.length; i++) dot += a[i]! * b[i]!;
		return dot;
	},
}));

import { app } from "../../../app";
import { runMigrations } from "../../../db/migrate";
import { runSeed } from "../../../db/seed";
import type { ApiResponse, AccountDto, SubscriptionDto } from "shared";

const BASE = "http://localhost";

beforeAll(async () => {
	await runMigrations();
	await runSeed();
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

async function createSub(
	apiKey: string,
	intent = "bitcoin price drops below 80k",
): Promise<SubscriptionDto> {
	const res = await app.request(`${BASE}/api/subscriptions`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${apiKey}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ intent }),
	});
	expect(res.status).toBe(201);
	const body = (await res.json()) as ApiResponse<SubscriptionDto>;
	return body.data!;
}

describe("Subscriptions API", () => {
	it("POST /api/subscriptions creates subscription with compiled config", async () => {
		const account = await createAccount();
		const sub = await createSub(account.apiKey);

		expect(sub.id).toBeDefined();
		expect(sub.rawIntent).toBe("bitcoin price drops below 80k");
		expect(Array.isArray(sub.connectors)).toBe(true);
		expect(sub.connectors.length).toBeGreaterThan(0);
		expect(sub.matcher.type).toBeOneOf([
			"semantic",
			"structured",
			"state_change",
		]);
		expect(sub.status).toBe("paused");
		expect(sub.deliveryMethod).toBe("websocket");
		expect(sub.createdAt).toBeDefined();
	});

	it("POST /api/subscriptions with webhook sets deliveryMethod and endpoint", async () => {
		const account = await createAccount();
		const res = await app.request(`${BASE}/api/subscriptions`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${account.apiKey}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				intent: "trump tweets",
				webhook: "https://example.com/hook",
			}),
		});
		expect(res.status).toBe(201);
		const body = (await res.json()) as ApiResponse<SubscriptionDto>;
		expect(body.data!.deliveryMethod).toBe("webhook");
		expect(body.data!.deliveryEndpoint).toBe("https://example.com/hook");
	});

	it.each([
		"http://localhost:5432/",
		"http://127.0.0.1/",
		"http://169.254.169.254/latest/meta-data/",
		"http://10.0.0.5/",
		"http://192.168.1.1/",
		"http://metadata.google.internal/",
		"file:///etc/passwd",
	])("POST /api/subscriptions rejects SSRF target %s", async (webhook) => {
		const account = await createAccount();
		const res = await app.request(`${BASE}/api/subscriptions`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${account.apiKey}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({ intent: "trump tweets", webhook }),
		});
		expect(res.status).toBe(400);
	});

	it("GET /api/subscriptions lists only current account subs", async () => {
		const account1 = await createAccount();
		const account2 = await createAccount();

		await createSub(account1.apiKey, "eth price alert");
		await createSub(account2.apiKey, "btc price alert");

		const res = await app.request(`${BASE}/api/subscriptions`, {
			headers: { Authorization: `Bearer ${account1.apiKey}` },
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as ApiResponse<SubscriptionDto[]>;
		expect(body.success).toBe(true);
		for (const sub of body.data!) {
			expect(sub.rawIntent).not.toBe("btc price alert");
		}
	});

	it("GET /api/subscriptions/:id returns correct sub", async () => {
		const account = await createAccount();
		const created = await createSub(account.apiKey, "polymarket election");

		const res = await app.request(`${BASE}/api/subscriptions/${created.id}`, {
			headers: { Authorization: `Bearer ${account.apiKey}` },
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as ApiResponse<SubscriptionDto>;
		expect(body.data!.id).toBe(created.id);
	});

	it("GET /api/subscriptions/:id returns 404 for another account's sub", async () => {
		const account1 = await createAccount();
		const account2 = await createAccount();
		const sub = await createSub(account1.apiKey, "news about AI");

		const res = await app.request(`${BASE}/api/subscriptions/${sub.id}`, {
			headers: { Authorization: `Bearer ${account2.apiKey}` },
		});
		expect(res.status).toBe(404);
	});

	it("PATCH /api/subscriptions/:id/pause sets status to paused", async () => {
		const account = await createAccount();
		const sub = await createSub(account.apiKey, "stock market drop");

		const res = await app.request(`${BASE}/api/subscriptions/${sub.id}/pause`, {
			method: "PATCH",
			headers: { Authorization: `Bearer ${account.apiKey}` },
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as ApiResponse<SubscriptionDto>;
		expect(body.data!.status).toBe("paused");
	});

	it("PATCH /api/subscriptions/:id/resume sets status to active", async () => {
		const account = await createAccount();
		const sub = await createSub(account.apiKey, "crypto news");

		const res = await app.request(
			`${BASE}/api/subscriptions/${sub.id}/resume`,
			{
				method: "PATCH",
				headers: { Authorization: `Bearer ${account.apiKey}` },
			},
		);
		expect(res.status).toBe(200);
		const body = (await res.json()) as ApiResponse<SubscriptionDto>;
		expect(body.data!.status).toBe("active");
	});

	it("DELETE /api/subscriptions/:id removes sub; 404 after", async () => {
		const account = await createAccount();
		const sub = await createSub(account.apiKey, "gold price");

		const del = await app.request(`${BASE}/api/subscriptions/${sub.id}`, {
			method: "DELETE",
			headers: { Authorization: `Bearer ${account.apiKey}` },
		});
		expect(del.status).toBe(200);

		const get = await app.request(`${BASE}/api/subscriptions/${sub.id}`, {
			headers: { Authorization: `Bearer ${account.apiKey}` },
		});
		expect(get.status).toBe(404);
	});

	it("all subscription routes return 401 without API key", async () => {
		const account = await createAccount();
		const sub = await createSub(account.apiKey, "weather forecast");

		const routes = [
			{ method: "POST", path: "/api/subscriptions" },
			{ method: "GET", path: "/api/subscriptions" },
			{ method: "GET", path: `/api/subscriptions/${sub.id}` },
			{ method: "PATCH", path: `/api/subscriptions/${sub.id}/pause` },
			{ method: "PATCH", path: `/api/subscriptions/${sub.id}/resume` },
			{ method: "DELETE", path: `/api/subscriptions/${sub.id}` },
		];

		for (const route of routes) {
			const res = await app.request(`${BASE}${route.path}`, {
				method: route.method,
			});
			expect(res.status).toBe(401);
		}
	});
});
