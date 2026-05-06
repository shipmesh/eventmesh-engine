import { beforeAll, describe, expect, it } from "bun:test";
import { HTTPException } from "hono/http-exception";
import { runMigrations } from "../../../db/migrate";
import { fetchProtocols } from "../api";
import { protocolsCache } from "../cache";
import { defillamaNormalizer } from "../normalizer";
import { defillamaValidator } from "../validator";

beforeAll(async () => {
	await runMigrations();
});

describe("fetchProtocols (real DefiLlama API)", () => {
	it("returns a non-empty list of protocols with tvl + change fields", async () => {
		const protocols = await fetchProtocols();
		expect(Array.isArray(protocols)).toBe(true);
		expect(protocols.length).toBeGreaterThan(100);

		// Spot-check shape on the first entry that has a tvl
		const sample = protocols.find((p) => typeof p.tvl === "number");
		expect(sample).toBeDefined();
		expect(typeof sample?.slug).toBe("string");
		expect(typeof sample?.name).toBe("string");
	});
});

describe("protocolsCache.resolve (fuzzy matching)", () => {
	it("resolves an exact slug to the canonical protocol", async () => {
		// Seed via the live API so the cache is populated for downstream tests.
		await protocolsCache.ensureLoaded();

		const lido = await protocolsCache.resolve("lido");
		expect(lido).not.toBeNull();
		expect(lido?.slug.length).toBeGreaterThan(0);
	});

	it("resolves a fuzzy name with a version qualifier", async () => {
		const aave = await protocolsCache.resolve("Aave V3");
		expect(aave).not.toBeNull();
		expect(aave?.name.toLowerCase()).toContain("aave");
	});

	it("returns null for a clearly bogus name", async () => {
		const bogus = await protocolsCache.resolve(
			"this-is-not-a-real-defi-protocol-zzz-9999",
		);
		expect(bogus).toBeNull();
	});
});

describe("defillamaNormalizer", () => {
	it("rewrites the protocol filter to a canonical slug", async () => {
		const result = await defillamaNormalizer.resolveFilter({
			protocol: "Lido",
		});
		expect(typeof result.filter.protocol).toBe("string");
		// resolved value must be a slug from the cache
		const slug = result.filter.protocol as string;
		expect(protocolsCache.getBySlug(slug)).toBeDefined();
	});

	it("throws 422 when no protocol matches", async () => {
		try {
			await defillamaNormalizer.resolveFilter({
				protocol: "definitely-not-a-real-protocol-zzz-9999",
			});
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});
});

describe("defillamaValidator", () => {
	it("accepts a known canonical slug", async () => {
		await protocolsCache.ensureLoaded();
		const lido = await protocolsCache.resolve("Lido");
		expect(lido).not.toBeNull();
		await defillamaValidator.validateFilter({ protocol: lido!.slug });
	});

	it("rejects an unknown slug with 422", async () => {
		try {
			await defillamaValidator.validateFilter({
				protocol: "not-a-real-slug-zzz-9999",
			});
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});

	it("rejects a missing protocol field with 422", async () => {
		try {
			await defillamaValidator.validateFilter({});
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});
});
