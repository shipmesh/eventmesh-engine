// Open-Meteo response types.
// Geocoding: https://geocoding-api.open-meteo.com/v1/search?name=...
// Forecast:  https://api.open-meteo.com/v1/forecast?latitude=..&longitude=..&current=...

export interface OpenMeteoGeocodeResult {
	id: number;
	name: string;
	latitude: number;
	longitude: number;
	country?: string;
	country_code?: string;
	admin1?: string;
	admin2?: string;
	timezone?: string;
}

export interface OpenMeteoGeocodeResponse {
	results?: OpenMeteoGeocodeResult[];
}

export interface OpenMeteoCurrent {
	time: string;
	interval?: number;
	temperature_2m: number;
	apparent_temperature: number;
	relative_humidity_2m: number;
	wind_speed_10m: number;
	wind_direction_10m: number;
	wind_gusts_10m: number;
	precipitation: number;
	rain: number;
	showers: number;
	snowfall: number;
	pressure_msl: number;
	surface_pressure: number;
}

export interface OpenMeteoCurrentUnits {
	time?: string;
	temperature_2m?: string;
	apparent_temperature?: string;
	relative_humidity_2m?: string;
	wind_speed_10m?: string;
	wind_direction_10m?: string;
	wind_gusts_10m?: string;
	precipitation?: string;
	rain?: string;
	showers?: string;
	snowfall?: string;
	pressure_msl?: string;
	surface_pressure?: string;
}

export interface OpenMeteoForecastResponse {
	latitude: number;
	longitude: number;
	timezone?: string;
	current?: OpenMeteoCurrent;
	current_units?: OpenMeteoCurrentUnits;
}

export type WeatherUnits = "metric" | "imperial";
