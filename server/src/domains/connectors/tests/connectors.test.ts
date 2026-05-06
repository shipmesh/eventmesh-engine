import { describe, it, expect, beforeAll } from "bun:test";
import { app } from "../../../app";
import { runMigrations } from "../../../db/migrate";
import { runSeed } from "../../../db/seed";
import type { ApiResponse, ConnectorDto } from "shared";

const BASE = "http://localhost";

beforeAll(async () => {
	await runMigrations();
	await runSeed();
});

describe("Connectors API", () => {
	it("GET /api/connectors returns seeded connectors (no auth required)", async () => {
		const res = await app.request(`${BASE}/api/connectors`);
		expect(res.status).toBe(200);
		const body = (await res.json()) as ApiResponse<ConnectorDto[]>;
		expect(body.success).toBe(true);
		expect(Array.isArray(body.data)).toBe(true);
		// Stable built-in connectors should be present even if other tests
		// inserted extra rows into the shared connectors table.
		const ids = body.data!.map((c) => c.id);
		expect(ids).toContain("defillama");
		expect(ids).toContain("polymarket");
		expect(ids).toContain("weather");
	});

	it("GET /api/connectors returns connectors with expected shape", async () => {
		const res = await app.request(`${BASE}/api/connectors`);
		const body = (await res.json()) as ApiResponse<ConnectorDto[]>;
		const connector = body.data![0]!;
		expect(connector.id).toBeDefined();
		expect(connector.name).toBeDefined();
		expect(connector.type).toBeDefined();
		expect(Array.isArray(connector.capabilities)).toBe(true);
		expect(connector.status).toBe("active");
	});
});
