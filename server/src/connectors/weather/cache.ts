import { logger } from "../../lib/logger";
import { geocodeCity } from "./api";
import type { OpenMeteoGeocodeResult } from "./types";

export interface ResolvedCity {
	id: number;
	name: string;
	latitude: number;
	longitude: number;
	country?: string;
	countryCode?: string;
	admin1?: string;
}

function normalizeQuery(s: string): string {
	return s.trim().toLowerCase().replace(/\s+/g, " ");
}

class GeocodeCache {
	private byQuery = new Map<string, ResolvedCity>();
	private inflight = new Map<string, Promise<ResolvedCity | null>>();

	async resolve(query: string): Promise<ResolvedCity | null> {
		const key = normalizeQuery(query);
		if (key.length === 0) return null;

		const cached = this.byQuery.get(key);
		if (cached) return cached;

		const existing = this.inflight.get(key);
		if (existing) return existing;

		const p = this.lookup(query, key);
		this.inflight.set(key, p);
		try {
			return await p;
		} finally {
			this.inflight.delete(key);
		}
	}

	private async lookup(
		query: string,
		key: string,
	): Promise<ResolvedCity | null> {
		const result = await geocodeCity(query);
		if (!result) {
			logger.warn({ query }, "Weather: geocoding returned no result");
			return null;
		}
		const resolved = toResolved(result);
		this.byQuery.set(key, resolved);
		logger.info(
			{
				query,
				name: resolved.name,
				country: resolved.country,
				latitude: resolved.latitude,
				longitude: resolved.longitude,
			},
			"Weather: geocoded city",
		);
		return resolved;
	}

	size(): number {
		return this.byQuery.size;
	}

	clear(): void {
		this.byQuery.clear();
	}
}

function toResolved(r: OpenMeteoGeocodeResult): ResolvedCity {
	return {
		id: r.id,
		name: r.name,
		latitude: r.latitude,
		longitude: r.longitude,
		country: r.country,
		countryCode: r.country_code,
		admin1: r.admin1,
	};
}

export const geocodeCache = new GeocodeCache();
