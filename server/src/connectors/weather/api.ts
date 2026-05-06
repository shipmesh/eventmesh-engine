import { logger } from "../../lib/logger";
import type {
	OpenMeteoCurrent,
	OpenMeteoCurrentUnits,
	OpenMeteoForecastResponse,
	OpenMeteoGeocodeResponse,
	OpenMeteoGeocodeResult,
	WeatherUnits,
} from "./types";

const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

const CURRENT_FIELDS = [
	"temperature_2m",
	"apparent_temperature",
	"relative_humidity_2m",
	"wind_speed_10m",
	"wind_direction_10m",
	"wind_gusts_10m",
	"precipitation",
	"rain",
	"showers",
	"snowfall",
	"pressure_msl",
	"surface_pressure",
].join(",");

async function fetchJson<T>(url: string): Promise<T | null> {
	try {
		const res = await fetch(url);
		if (!res.ok) {
			logger.error({ status: res.status, url }, "Weather API request failed");
			return null;
		}
		return (await res.json()) as T;
	} catch (err) {
		logger.error({ err, url }, "Weather API fetch error");
		return null;
	}
}

export async function geocodeCity(
	name: string,
): Promise<OpenMeteoGeocodeResult | null> {
	const url = `${GEOCODE_URL}?name=${encodeURIComponent(name)}&count=1&language=en&format=json`;
	const json = await fetchJson<OpenMeteoGeocodeResponse>(url);
	return json?.results?.[0] ?? null;
}

export async function fetchCurrentWeather(
	latitude: number,
	longitude: number,
	units: WeatherUnits,
): Promise<{ current: OpenMeteoCurrent; units: OpenMeteoCurrentUnits } | null> {
	const params = new URLSearchParams({
		latitude: String(latitude),
		longitude: String(longitude),
		current: CURRENT_FIELDS,
	});
	if (units === "imperial") {
		params.set("temperature_unit", "fahrenheit");
		params.set("wind_speed_unit", "mph");
		params.set("precipitation_unit", "inch");
	} else {
		params.set("wind_speed_unit", "ms");
	}

	const url = `${FORECAST_URL}?${params.toString()}`;
	const json = await fetchJson<OpenMeteoForecastResponse>(url);
	if (!json?.current) return null;
	return { current: json.current, units: json.current_units ?? {} };
}
