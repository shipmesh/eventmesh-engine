import { describe, it, expect, beforeAll } from "bun:test";
import { app } from "../../../app";
import { runMigrations } from "../../../db/migrate";
import type { ApiResponse, AccountDto, AccountStatsDto } from "shared";

const BASE = "http://localhost";

beforeAll(async () => {
	await runMigrations();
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

describe("Account API", () => {
	it("GET /api/account returns zero stats for a fresh account", async () => {
		const account = await createAccount();
		const res = await app.request(`${BASE}/api/account`, {
			headers: { Authorization: `Bearer ${account.apiKey}` },
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as ApiResponse<AccountStatsDto>;
		expect(body.success).toBe(true);
		expect(body.data?.id).toBe(account.id);
		expect(body.data?.totalDeliveries).toBe(0);
		expect(body.data?.activeSubs).toBe(0);
		expect(body.data?.createdAt).toBeDefined();
	});

	it("GET /api/account returns 401 without API key", async () => {
		const res = await app.request(`${BASE}/api/account`);
		expect(res.status).toBe(401);
	});
});
