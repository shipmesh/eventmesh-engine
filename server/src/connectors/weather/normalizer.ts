import { HTTPException } from "hono/http-exception";
import type {
	CanonicalEvent,
	ConnectorNormalizer,
	ConnectorNormalizerResult,
} from "../types";
import { geocodeCache } from "./cache";
import type { WeatherUnits } from "./types";

function parseUnits(value: unknown): WeatherUnits {
	if (value === "metric" || value === "imperial") return value;
	return "imperial";
}

export const weatherNormalizer: ConnectorNormalizer = {
	async resolveFilter(
		filter: Record<string, unknown>,
	): Promise<ConnectorNormalizerResult> {
		const cityRaw = filter.city;
		if (typeof cityRaw !== "string" || cityRaw.trim().length === 0) {
			throw new HTTPException(422, {
				message: "Weather filter requires a non-empty 'city' field.",
			});
		}

		const city = await geocodeCache.resolve(cityRaw);
		if (!city) {
			throw new HTTPException(422, {
				message: `Could not resolve city "${cityRaw}". Try a more specific name (e.g. "Cambridge UK").`,
			});
		}

		const units = parseUnits(filter.units);

		return {
			filter: {
				city: city.name,
				latitude: city.latitude,
				longitude: city.longitude,
				units,
			},
		};
	},

	preprocessMatcher(
		_event: CanonicalEvent,
		matcherConfig: Record<string, unknown>,
	): Record<string, unknown> {
		return matcherConfig;
	},
};
