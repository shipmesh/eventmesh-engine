import { z } from "zod";
import type { ConnectorPrompt } from "../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"Current weather monitoring (Open-Meteo) — temperature, humidity, wind, precipitation, pressure for any city. Threshold-based alerts (rain starting, temperature crossing a value, wind gusts above a limit) and general weather tracking. Polled every 5 minutes; the underlying API updates on a 15-minute cadence.",

	filterKeys: [
		{
			key: "city",
			type: "string",
			description:
				'City name — pass exactly as the user wrote it (e.g. "Berlin", "New York", "St Petersburg"). Eventmesh geocodes via Open-Meteo. For ambiguous names ("Springfield", "Cambridge"), include country or state ("Cambridge UK", "Springfield Illinois").',
			example: "Berlin",
			required: true,
		},
		{
			key: "units",
			type: "string",
			description:
				'Unit system. Either "imperial" (°F, mph, inch — DEFAULT) or "metric" (°C, m/s, mm). Use whichever the user implied — temperature in Fahrenheit or wind in mph → imperial; Celsius or m/s → metric. If unclear, use imperial.',
			example: "imperial",
		},
	],

	matcherGuidance: [
		{
			type: "state_change",
			when: 'General weather tracking ("London weather updates", "track Tokyo weather"): use state_change with event_type "weather_update".',
			eventType: "weather_update",
		},
		{
			type: "structured",
			when: 'Rain detection ("alert when it rains in Berlin", "notify on rain in NYC"): use structured with conditions on "rain" > 0 (or "precipitation" > 0 to also catch showers/snow).',
		},
		{
			type: "structured",
			when: 'Snowfall ("snowing in Reykjavik"): use structured with { snowfall: { $gt: 0 } }.',
		},
		{
			type: "structured",
			when: 'Temperature thresholds ("NYC above 90°F", "Chicago below freezing"): use structured with conditions on "temperature". Threshold values must be in the same unit system as the units filter (°F for imperial, °C for metric).',
		},
		{
			type: "structured",
			when: 'Wind gusts or wind speed ("wind gusts above 40 mph in Miami"): use structured with conditions on "windGusts" or "windSpeed".',
		},
		{
			type: "structured",
			when: 'Humidity ("humidity above 80% in Singapore"): use structured with conditions on "humidity" (0–100).',
		},
	],

	rules: [
		'ALWAYS include a "city" filter. The city name is the only required field.',
		"Pass the city verbatim — Eventmesh handles the geocoding.",
		'For ambiguous names ("Cambridge", "Springfield", "Portland"), preserve any disambiguator the user gave ("Cambridge UK", "Portland Oregon").',
		'Default units are imperial (°F, mph, inch). Set units: "metric" if the user uses Celsius, m/s, mm, or asks for metric explicitly.',
		"Threshold values must match the chosen units — 90 with imperial = 90°F; 90 with metric = 90°C. Pick the units that match the threshold the user wrote.",
		"Available structured fields: temperature, apparentTemperature, humidity, windSpeed, windDirection, windGusts, precipitation, rain, showers, snowfall, pressureMsl, surfacePressure.",
		'Event type: "weather_update". There are no separate "rain_started" / "temp_crossed" event types — express those via structured conditions on the relevant field.',
		"Humidity is a percentage (0–100). Wind direction is degrees (0–360). Pressure is in hPa.",
	],

	examples: [
		{
			intent: "alert me when it rains in Berlin",
			output: {
				filter: { city: "Berlin" },
				matcher: {
					type: "structured",
					config: { conditions: [{ rain: { $gt: 0 } }] },
				},
			},
		},
		{
			intent: "notify when temperature in New York exceeds 90°F",
			output: {
				filter: { city: "New York", units: "imperial" },
				matcher: {
					type: "structured",
					config: { conditions: [{ temperature: { $gt: 90 } }] },
				},
			},
		},
		{
			intent: "London weather updates",
			output: {
				filter: { city: "London" },
				matcher: {
					type: "state_change",
					config: { event_type: "weather_update" },
				},
			},
		},
		{
			intent: "snowfall in Reykjavik",
			output: {
				filter: { city: "Reykjavik" },
				matcher: {
					type: "structured",
					config: { conditions: [{ snowfall: { $gt: 0 } }] },
				},
			},
		},
		{
			intent: "wind gusts above 40 mph in Miami",
			output: {
				filter: { city: "Miami", units: "imperial" },
				matcher: {
					type: "structured",
					config: { conditions: [{ windGusts: { $gt: 40 } }] },
				},
			},
		},
		{
			intent: "track Tokyo weather in metric",
			output: {
				filter: { city: "Tokyo", units: "metric" },
				matcher: {
					type: "state_change",
					config: { event_type: "weather_update" },
				},
			},
		},
		{
			intent: "humidity above 80% in Singapore",
			output: {
				filter: { city: "Singapore" },
				matcher: {
					type: "structured",
					config: { conditions: [{ humidity: { $gt: 80 } }] },
				},
			},
		},
		{
			intent: "temperature drops below freezing in Chicago",
			output: {
				filter: { city: "Chicago", units: "imperial" },
				matcher: {
					type: "structured",
					config: { conditions: [{ temperature: { $lt: 32 } }] },
				},
			},
		},
	],

	filterSchema: z.object({
		city: z.string().min(1),
		units: z.enum(["metric", "imperial"]).optional(),
	}),
};
