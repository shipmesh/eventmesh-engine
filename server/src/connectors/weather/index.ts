import type { ConnectorDefinition } from "../types";
export { WeatherConnector } from "./connector";
export { weatherNormalizer } from "./normalizer";
export { connectorPrompt } from "./prompt";
import { WeatherConnector } from "./connector";
import { weatherNormalizer } from "./normalizer";
import { connectorPrompt } from "./prompt";

export const weatherConnectorDefinition = {
	id: "weather",
	factory: () => new WeatherConnector(),
	normalizer: weatherNormalizer,
	prompt: connectorPrompt,
	config: {
		id: "weather",
		name: "Weather",
		type: "polling",
		capabilities: [
			"weather",
			"current-conditions",
			"temperature-alerts",
			"rain-alerts",
			"snow-alerts",
			"wind-alerts",
			"humidity-alerts",
			"pressure-alerts",
		],
		schema: {
			city: "string",
			latitude: "number",
			longitude: "number",
			units: "string",
			temperature: "number",
			apparentTemperature: "number",
			humidity: "number",
			windSpeed: "number",
			windDirection: "number",
			windGusts: "number",
			precipitation: "number",
			rain: "number",
			showers: "number",
			snowfall: "number",
			pressureMsl: "number",
			surfacePressure: "number",
		},
		filterParams: ["city", "latitude", "longitude", "units"],
		eventTypes: ["weather_update"],
		status: "active",
	},
} satisfies ConnectorDefinition;
