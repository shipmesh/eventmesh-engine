import { describe, it, expect, beforeAll, beforeEach } from "bun:test";
import { app } from "../../../app";
import { runMigrations } from "../../../db/migrate";
import { _resetRateLimitState } from "../../../middlewares/rate-limit";
import type { ApiResponse, AccountDto } from "shared";

const BASE = "http://localhost";

beforeAll(async () => {
	await runMigrations();
});

beforeEach(() => {
	_resetRateLimitState();
});

describe("Auth API", () => {
	it("POST /auth/login creates an account with an API key", async () => {
		const res = await app.request(`${BASE}/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ fingerprint: `fp-${crypto.randomUUID()}` }),
		});
		expect(res.status).toBe(201);
		const body = (await res.json()) as ApiResponse<AccountDto>;
		expect(body.success).toBe(true);
		expect(body.data?.apiKey).toMatch(/^em_[0-9a-f]{32}$/);
	});

	it("POST /auth/login with valid email succeeds", async () => {
		const res = await app.request(`${BASE}/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				email: "test@example.com",
				fingerprint: `fp-${crypto.randomUUID()}`,
			}),
		});
		expect(res.status).toBe(201);
		const body = (await res.json()) as ApiResponse<AccountDto>;
		expect(body.success).toBe(true);
		expect(body.data?.apiKey).toMatch(/^em_[0-9a-f]{32}$/);
	});

	it("POST /auth/login with invalid email returns 400", async () => {
		const res = await app.request(`${BASE}/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				email: "not-an-email",
				fingerprint: `fp-${crypto.randomUUID()}`,
			}),
		});
		expect(res.status).toBe(400);
	});

	it("POST /auth/login without fingerprint returns 400", async () => {
		const res = await app.request(`${BASE}/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({}),
		});
		expect(res.status).toBe(400);
	});

	it("POST /auth/login with no body returns 400 (fingerprint required)", async () => {
		const res = await app.request(`${BASE}/auth/login`, {
			method: "POST",
		});
		expect(res.status).toBe(400);
	});

	it("two concurrent logins with same fingerprint return same account", async () => {
		const fingerprint = "test-fingerprint-concurrent";
		const [res1, res2] = await Promise.all([
			app.request(`${BASE}/auth/login`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Forwarded-For": "10.0.0.1",
				},
				body: JSON.stringify({ fingerprint }),
			}),
			app.request(`${BASE}/auth/login`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Forwarded-For": "10.0.0.2",
				},
				body: JSON.stringify({ fingerprint }),
			}),
		]);
		const body1 = (await res1.json()) as ApiResponse<AccountDto>;
		const body2 = (await res2.json()) as ApiResponse<AccountDto>;
		// One creates, one retrieves — both return the same account
		expect(body1.data?.id).toBe(body2.data?.id);
		expect(body1.data?.apiKey).toBe(body2.data?.apiKey);
	});

	it("login with fingerprint returns existing account on second call", async () => {
		const fingerprint = "test-fingerprint-dedup";
		const res1 = await app.request(`${BASE}/auth/login`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-Forwarded-For": "10.1.0.1",
			},
			body: JSON.stringify({ fingerprint }),
		});
		expect(res1.status).toBe(201);
		const body1 = (await res1.json()) as ApiResponse<AccountDto>;
		expect(body1.message).toBe("Account created");

		_resetRateLimitState();

		const res2 = await app.request(`${BASE}/auth/login`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-Forwarded-For": "10.1.0.1",
			},
			body: JSON.stringify({ fingerprint }),
		});
		expect(res2.status).toBe(200);
		const body2 = (await res2.json()) as ApiResponse<AccountDto>;
		expect(body2.message).toBe("Account retrieved");
		expect(body2.data?.id).toBe(body1.data?.id);
		expect(body2.data?.apiKey).toBe(body1.data?.apiKey);
	});

	it("different fingerprints create different accounts", async () => {
		const res1 = await app.request(`${BASE}/auth/login`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-Forwarded-For": "10.3.0.1",
			},
			body: JSON.stringify({ fingerprint: "fp-alpha" }),
		});

		_resetRateLimitState();

		const res2 = await app.request(`${BASE}/auth/login`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-Forwarded-For": "10.3.0.2",
			},
			body: JSON.stringify({ fingerprint: "fingerprint-beta" }),
		});

		expect(res1.status).toBe(201);
		expect(res2.status).toBe(201);
		const body1 = (await res1.json()) as ApiResponse<AccountDto>;
		const body2 = (await res2.json()) as ApiResponse<AccountDto>;
		expect(body1.data?.id).not.toBe(body2.data?.id);
	});

	it("rate limit still applies when no forwarding IP header is present", async () => {
		// No x-forwarded-for / cf-connecting-ip / x-real-ip
		const res1 = await app.request(`${BASE}/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ fingerprint: `fp-${crypto.randomUUID()}` }),
		});
		expect(res1.status).toBe(201);

		const res2 = await app.request(`${BASE}/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ fingerprint: `fp-${crypto.randomUUID()}` }),
		});
		expect(res2.status).toBe(429);
	});

	it("rate limit returns 429 on rapid successive calls from same IP", async () => {
		const res1 = await app.request(`${BASE}/auth/login`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-Forwarded-For": "10.4.0.1",
			},
			body: JSON.stringify({ fingerprint: `fp-${crypto.randomUUID()}` }),
		});
		expect(res1.status).toBe(201);

		const res2 = await app.request(`${BASE}/auth/login`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-Forwarded-For": "10.4.0.1",
			},
			body: JSON.stringify({ fingerprint: `fp-${crypto.randomUUID()}` }),
		});
		expect(res2.status).toBe(429);
		const body2 = (await res2.json()) as ApiResponse<null>;
		expect(body2.success).toBe(false);
		expect(body2.message).toMatch(/Too many login attempts/);
	});
});
