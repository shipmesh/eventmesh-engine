import { beforeAll, describe, expect, it } from "bun:test";
import { HTTPException } from "hono/http-exception";
import { runMigrations } from "../../../db/migrate";
import { fetchCurrentWeather, geocodeCity } from "../api";
import { geocodeCache } from "../cache";
import { weatherNormalizer } from "../normalizer";

beforeAll(async () => {
	await runMigrations();
});

describe("Open-Meteo geocoding (real network)", () => {
	it("resolves a well-known city", async () => {
		const result = await geocodeCity("Berlin");
		expect(result).not.toBeNull();
		expect(typeof result?.latitude).toBe("number");
		expect(typeof result?.longitude).toBe("number");
		expect(result?.country_code).toBe("DE");
	}, 20_000);

	it("resolves a multi-word city with URL-encoded spaces", async () => {
		const result = await geocodeCity("St Petersburg");
		expect(result).not.toBeNull();
		expect(typeof result?.latitude).toBe("number");
		expect(typeof result?.longitude).toBe("number");
	}, 20_000);

	it("returns null for an obvious non-city", async () => {
		const result = await geocodeCity("zzz-not-a-real-city-xyz-9999");
		expect(result).toBeNull();
	}, 20_000);
});

describe("Open-Meteo current weather (real network)", () => {
	it("returns the full set of current fields in imperial units", async () => {
		// Berlin
		const out = await fetchCurrentWeather(52.52, 13.41, "imperial");
		expect(out).not.toBeNull();
		const c = out!.current;
		expect(typeof c.time).toBe("string");
		expect(typeof c.temperature_2m).toBe("number");
		expect(typeof c.apparent_temperature).toBe("number");
		expect(typeof c.relative_humidity_2m).toBe("number");
		expect(typeof c.wind_speed_10m).toBe("number");
		expect(typeof c.wind_direction_10m).toBe("number");
		expect(typeof c.wind_gusts_10m).toBe("number");
		expect(typeof c.precipitation).toBe("number");
		expect(typeof c.pressure_msl).toBe("number");
		// Imperial unit hints surface in current_units
		expect(out!.units.temperature_2m?.toLowerCase()).toContain("f");
	}, 20_000);

	it("returns metric units when requested", async () => {
		const out = await fetchCurrentWeather(52.52, 13.41, "metric");
		expect(out).not.toBeNull();
		expect(out!.units.temperature_2m).toBeDefined();
		// Metric temps in Celsius — sanity check (Berlin shouldn't be triple-digit °C)
		expect(Math.abs(out!.current.temperature_2m)).toBeLessThan(100);
	}, 20_000);
});

describe("weatherNormalizer.resolveFilter", () => {
	it("resolves a city to coordinates and defaults units to imperial", async () => {
		geocodeCache.clear();
		const out = await weatherNormalizer.resolveFilter({ city: "Berlin" });
		expect(typeof out.filter.latitude).toBe("number");
		expect(typeof out.filter.longitude).toBe("number");
		expect(out.filter.units).toBe("imperial");
		expect(typeof out.filter.city).toBe("string");
	}, 20_000);

	it("preserves an explicit units value", async () => {
		const out = await weatherNormalizer.resolveFilter({
			city: "Tokyo",
			units: "metric",
		});
		expect(out.filter.units).toBe("metric");
	}, 20_000);

	it("falls back to imperial for an invalid units value", async () => {
		const out = await weatherNormalizer.resolveFilter({
			city: "London",
			units: "kelvin",
		});
		expect(out.filter.units).toBe("imperial");
	}, 20_000);

	it("throws 422 when city is missing", async () => {
		try {
			await weatherNormalizer.resolveFilter({});
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});

	it("throws 422 when city cannot be geocoded", async () => {
		try {
			await weatherNormalizer.resolveFilter({
				city: "zzz-not-a-real-city-xyz-9999",
			});
			throw new Error("expected throw");
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	}, 20_000);
});

describe("geocodeCache", () => {
	it("returns the same resolved result on repeated lookups", async () => {
		geocodeCache.clear();
		const a = await geocodeCache.resolve("Paris");
		const b = await geocodeCache.resolve("paris");
		expect(a).not.toBeNull();
		expect(b).not.toBeNull();
		expect(b?.latitude).toBe(a!.latitude);
		expect(b?.longitude).toBe(a!.longitude);
		expect(geocodeCache.size()).toBe(1);
	}, 20_000);
});
