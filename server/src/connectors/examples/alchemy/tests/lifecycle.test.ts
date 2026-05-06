import { describe, it, expect, beforeAll, mock } from "bun:test";
import { eq, and, sql } from "drizzle-orm";

mock.module("../../../../domains/subscriptions/compiler", () => ({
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

import { app } from "../../../../app";
import { db } from "../../../../db";
import { runMigrations } from "../../../../db/migrate";
import { connectorRules } from "../../../../db/schema";
import { runSeed } from "../../../../db/seed";
import type { ApiResponse, AccountDto, SubscriptionDto } from "shared";

const BASE = "http://localhost";
// Allow time for LLM compiler (2 subscriptions = 2 OpenRouter calls ~5–8s each)
const TIMEOUT = 60_000;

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

async function createSub(apiKey: string): Promise<SubscriptionDto> {
	const res = await app.request(`${BASE}/api/subscriptions`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${apiKey}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			intent: "notify me when bitcoin price goes above 100000 dollars",
		}),
	});
	expect(res.status).toBe(201);
	const body = (await res.json()) as ApiResponse<SubscriptionDto>;
	return body.data!;
}

async function resumeSub(
	apiKey: string,
	subId: string,
): Promise<SubscriptionDto> {
	const res = await app.request(`${BASE}/api/subscriptions/${subId}/resume`, {
		method: "PATCH",
		headers: { Authorization: `Bearer ${apiKey}` },
	});
	expect(res.status).toBe(200);
	const body = (await res.json()) as ApiResponse<SubscriptionDto>;
	return body.data!;
}

async function pauseSub(
	apiKey: string,
	subId: string,
): Promise<SubscriptionDto> {
	const res = await app.request(`${BASE}/api/subscriptions/${subId}/pause`, {
		method: "PATCH",
		headers: { Authorization: `Bearer ${apiKey}` },
	});
	expect(res.status).toBe(200);
	const body = (await res.json()) as ApiResponse<SubscriptionDto>;
	return body.data!;
}

async function getRulesForConnector(connectorId: string) {
	return db
		.select()
		.from(connectorRules)
		.where(eq(connectorRules.connectorId, connectorId));
}

function normalizeFilter(filter: Record<string, unknown>): string {
	return JSON.stringify(Object.fromEntries(Object.entries(filter).sort()));
}

describe("Connector lifecycle (connector_rules ref counting)", () => {
	it(
		"resume creates connector_rule with refCount=1",
		async () => {
			const account = await createAccount();
			const sub = await createSub(account.apiKey);

			// Sub is paused at creation; resume it
			const connectorId = sub.connectors[0]?.connector_id ?? "cryptoprices";

			// Clean slate — remove any existing rules for this connector
			await db
				.delete(connectorRules)
				.where(eq(connectorRules.connectorId, connectorId));

			await resumeSub(account.apiKey, sub.id);

			const rules = await getRulesForConnector(connectorId);
			expect(rules.length).toBeGreaterThanOrEqual(1);

			// Find a rule matching sub's filter
			const filter = sub.connectors[0]?.filter ?? {};
			const normalizedFilter = normalizeFilter(filter);
			const matchingRule = rules.find(
				(r) =>
					normalizeFilter(r.filter as Record<string, unknown>) ===
					normalizedFilter,
			);
			expect(matchingRule).toBeDefined();
			expect(matchingRule!.refCount).toBeGreaterThanOrEqual(1);
		},
		TIMEOUT,
	);

	it(
		"resume same filter again increments refCount",
		async () => {
			const account = await createAccount();

			// Create two subs with same intent (same filter expected from compiler)
			const sub1 = await createSub(account.apiKey);
			const sub2 = await createSub(account.apiKey);

			const connectorId = sub1.connectors[0]?.connector_id ?? "cryptoprices";

			// Clean slate
			await db
				.delete(connectorRules)
				.where(eq(connectorRules.connectorId, connectorId));

			await resumeSub(account.apiKey, sub1.id);
			const rulesAfterFirst = await getRulesForConnector(connectorId);
			const initialCount = rulesAfterFirst.reduce(
				(sum, r) => sum + r.refCount,
				0,
			);

			// Sub2 likely has same filter from same intent — resume it
			await resumeSub(account.apiKey, sub2.id);
			const rulesAfterSecond = await getRulesForConnector(connectorId);
			const finalCount = rulesAfterSecond.reduce(
				(sum, r) => sum + r.refCount,
				0,
			);

			expect(finalCount).toBeGreaterThan(initialCount);
		},
		TIMEOUT,
	);

	it(
		"pause decrements refCount",
		async () => {
			const account = await createAccount();
			const sub = await createSub(account.apiKey);
			const connectorId = sub.connectors[0]?.connector_id ?? "cryptoprices";

			// Clean slate
			await db
				.delete(connectorRules)
				.where(eq(connectorRules.connectorId, connectorId));

			await resumeSub(account.apiKey, sub.id);
			const rulesAfterResume = await getRulesForConnector(connectorId);
			const countAfterResume = rulesAfterResume.reduce(
				(sum, r) => sum + r.refCount,
				0,
			);

			await pauseSub(account.apiKey, sub.id);
			const rulesAfterPause = await getRulesForConnector(connectorId);
			const countAfterPause = rulesAfterPause.reduce(
				(sum, r) => sum + r.refCount,
				0,
			);

			expect(countAfterPause).toBeLessThan(countAfterResume);
		},
		TIMEOUT,
	);

	it(
		"pause to refCount=0 deactivates the rule (soft delete)",
		async () => {
			const account = await createAccount();
			const sub = await createSub(account.apiKey);
			const connectorId = sub.connectors[0]?.connector_id ?? "cryptoprices";

			// Clean slate
			await db
				.delete(connectorRules)
				.where(eq(connectorRules.connectorId, connectorId));

			await resumeSub(account.apiKey, sub.id);

			const filter = sub.connectors[0]?.filter ?? {};
			const normalizedFilter = normalizeFilter(filter);

			await pauseSub(account.apiKey, sub.id);

			const remaining = await db
				.select()
				.from(connectorRules)
				.where(
					and(
						eq(connectorRules.connectorId, connectorId),
						sql`${connectorRules.filter} = ${normalizedFilter}::jsonb`,
					),
				);

			// Rule should still exist but with refCount=0 and deactivatedAt set
			expect(remaining.length).toBe(1);
			expect(remaining[0]!.refCount).toBe(0);
			expect(remaining[0]!.deactivatedAt).not.toBeNull();
		},
		TIMEOUT,
	);
});
