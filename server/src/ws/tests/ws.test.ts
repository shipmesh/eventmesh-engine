import { describe, it, expect, beforeAll } from "bun:test";
import { app } from "../../app";
import { runMigrations } from "../../db/migrate";
import { runSeed } from "../../db/seed";

const BASE = "http://localhost";

beforeAll(async () => {
	await runMigrations();
	await runSeed();
});

describe("WebSocket endpoint", () => {
	// Note: createBunWebSocket requires a real Bun server (not app.request),
	// so these tests verify the route is registered and the handler runs —
	// a 500 is expected in app.request() mode because there is no real Bun env.

	it("GET /ws route is registered (not 404)", async () => {
		const res = await app.request(`${BASE}/ws`, {
			method: "GET",
			headers: {
				Upgrade: "websocket",
				Connection: "Upgrade",
				"Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
				"Sec-WebSocket-Version": "13",
			},
		});
		// 101 = upgraded, 400/426 = rejected upgrade, 500 = no real Bun server in test mode
		expect(res.status).not.toBe(404);
	});

	// Authentication now happens via the first WS message (`{op:"auth", key:"..."}`)
	// rather than a URL query parameter, so there is no URL form to test here —
	// the message-level flow is exercised by the delivery integration tests.
});
