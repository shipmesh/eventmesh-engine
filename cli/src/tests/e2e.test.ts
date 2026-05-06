import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";

mock.module("../../../server/src/domains/subscriptions/compiler", () => ({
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
			sensitivity: null,
		},
		embedding: null,
	}),
}));

import { app } from "../../../server/src/app";
import { runMigrations } from "../../../server/src/db/migrate";
import { runSeed } from "../../../server/src/db/seed";
import { createApiClient } from "../api";

// Allow time for LLM compiler
const TIMEOUT = 30_000;

let server: ReturnType<typeof Bun.serve>;
let SERVER_URL: string;

let apiKey: string;
let subId: string;

beforeAll(async () => {
	await runMigrations();
	await runSeed();
	server = Bun.serve({ fetch: app.fetch, port: 0 });
	SERVER_URL = `http://localhost:${server.port}`;
});

afterAll(() => {
	server?.stop();
});

describe("CLI e2e", () => {
	it("login creates account with an apiKey", async () => {
		const client = createApiClient({ serverUrl: SERVER_URL });
		const account = await client.login("cli-e2e-test-fingerprint");
		expect(account.apiKey).toBeTruthy();
		apiKey = account.apiKey;
	});

	it(
		"subscribe returns compiled config in paused state",
		async () => {
			const authedClient = createApiClient({ serverUrl: SERVER_URL, apiKey });
			const sub = await authedClient.createSubscription({
				intent: "bitcoin price drops below 80k",
				limit: 10,
			});
			expect(sub.id).toBeTruthy();
			expect(sub.status).toBe("paused");
			expect(sub.rawIntent).toBe("bitcoin price drops below 80k");
			expect(sub.limit).toBe(10);
			subId = sub.id;
		},
		TIMEOUT,
	);

	it("inspect returns same config as subscribe", async () => {
		const authedClient = createApiClient({ serverUrl: SERVER_URL, apiKey });
		const sub = await authedClient.getSubscription(subId);
		expect(sub.id).toBe(subId);
		expect(sub.rawIntent).toBe("bitcoin price drops below 80k");
		expect(sub.limit).toBe(10);
	});

	it("list includes subscription after creation", async () => {
		const authedClient = createApiClient({ serverUrl: SERVER_URL, apiKey });
		const subs = await authedClient.listSubscriptions();
		expect(subs.some((s) => s.id === subId)).toBe(true);
	});

	it("pause/resume toggle status", async () => {
		const authedClient = createApiClient({ serverUrl: SERVER_URL, apiKey });

		const resumed = await authedClient.resumeSubscription(subId);
		expect(resumed.status).toBe("active");

		const paused = await authedClient.pauseSubscription(subId);
		expect(paused.status).toBe("paused");
	});

	it("delete removes subscription (404 on getSubscription after)", async () => {
		const authedClient = createApiClient({ serverUrl: SERVER_URL, apiKey });
		await authedClient.deleteSubscription(subId);

		let threw = false;
		try {
			await authedClient.getSubscription(subId);
		} catch {
			threw = true;
		}
		expect(threw).toBe(true);
	});
});
