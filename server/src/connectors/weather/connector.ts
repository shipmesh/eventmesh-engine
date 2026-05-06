import { gt } from "drizzle-orm";
import { db } from "../../db";
import { connectorRules } from "../../db/schema";
import { logger } from "../../lib/logger";
import { enqueueEvent } from "../../queue/event-queue";
import type { BaseConnector, CanonicalEvent } from "../types";
import { fetchCurrentWeather } from "./api";
import type { OpenMeteoCurrent, WeatherUnits } from "./types";

const POLL_INTERVAL_MS = 5 * 60_000; // 5 minutes — Open-Meteo updates ~every 15 min
const SEEN_IDS_CAP = 5000;

interface PollTarget {
	city: string;
	latitude: number;
	longitude: number;
	units: WeatherUnits;
}

function targetKey(t: PollTarget): string {
	return `${t.latitude}:${t.longitude}:${t.units}`;
}

function parseUnits(v: unknown): WeatherUnits {
	return v === "metric" ? "metric" : "imperial";
}

function formatText(
	city: string,
	c: OpenMeteoCurrent,
	units: WeatherUnits,
): string {
	const tempUnit = units === "imperial" ? "°F" : "°C";
	const windUnit = units === "imperial" ? "mph" : "m/s";
	const precipUnit = units === "imperial" ? "in" : "mm";
	const precipPart =
		c.precipitation > 0
			? `, precip ${c.precipitation}${precipUnit}`
			: ", no precip";
	return `${city}: ${c.temperature_2m}${tempUnit}, feels ${c.apparent_temperature}${tempUnit}, wind ${c.wind_speed_10m} ${windUnit}${precipPart}`;
}

export class WeatherConnector implements BaseConnector {
	private seenIds = new Set<string>();
	private timer: ReturnType<typeof setInterval> | null = null;

	start(): void {
		this.poll();
		this.timer = setInterval(() => this.poll(), POLL_INTERVAL_MS);
	}

	stop(): void {
		if (this.timer) {
			clearInterval(this.timer);
			this.timer = null;
		}
	}

	private async collectTargets(): Promise<PollTarget[]> {
		const activeRules = await db
			.select({ filter: connectorRules.filter })
			.from(connectorRules)
			.where(gt(connectorRules.refCount, 0));

		const seen = new Map<string, PollTarget>();
		for (const rule of activeRules) {
			const filter = rule.filter as Record<string, unknown> | null;
			if (!filter || typeof filter !== "object") continue;
			const lat = filter.latitude;
			const lon = filter.longitude;
			const city = filter.city;
			if (
				typeof lat !== "number" ||
				typeof lon !== "number" ||
				typeof city !== "string"
			) {
				continue;
			}
			const target: PollTarget = {
				city,
				latitude: lat,
				longitude: lon,
				units: parseUnits(filter.units),
			};
			seen.set(targetKey(target), target);
		}
		return [...seen.values()];
	}

	private async poll(): Promise<void> {
		let targets: PollTarget[];
		try {
			targets = await this.collectTargets();
		} catch (err) {
			logger.error({ err }, "Weather: failed to load active rules");
			return;
		}

		if (targets.length === 0) {
			logger.debug("Weather: no active targets, skipping poll");
			return;
		}

		logger.info({ targets: targets.length }, "Weather: polling");

		const results = await Promise.all(
			targets.map(async (t) => ({
				target: t,
				result: await fetchCurrentWeather(t.latitude, t.longitude, t.units),
			})),
		);

		for (const { target, result } of results) {
			if (!result) continue;
			const event = this.toEvent(target, result.current);
			if (this.seenIds.has(event.id)) continue;
			if (this.seenIds.size >= SEEN_IDS_CAP) {
				const oldest = this.seenIds.values().next().value;
				if (oldest) this.seenIds.delete(oldest);
			}
			this.seenIds.add(event.id);
			enqueueEvent(event).catch((err) => {
				logger.error(
					{ err, eventId: event.id },
					"Failed to enqueue weather event",
				);
			});
		}
	}

	private toEvent(target: PollTarget, c: OpenMeteoCurrent): CanonicalEvent {
		const safeTime = c.time.replaceAll(":", "-");
		const id = `weather-${target.latitude}-${target.longitude}-${target.units}-${safeTime}`;
		return {
			id,
			connectorId: "weather",
			type: "weather_update",
			timestamp: new Date(c.time).toISOString(),
			meta: {
				city: target.city,
				latitude: target.latitude,
				longitude: target.longitude,
				units: target.units,
			},
			text: formatText(target.city, c, target.units),
			fields: {
				city: target.city,
				latitude: target.latitude,
				longitude: target.longitude,
				units: target.units,
				temperature: c.temperature_2m,
				apparentTemperature: c.apparent_temperature,
				humidity: c.relative_humidity_2m,
				windSpeed: c.wind_speed_10m,
				windDirection: c.wind_direction_10m,
				windGusts: c.wind_gusts_10m,
				precipitation: c.precipitation,
				rain: c.rain,
				showers: c.showers,
				snowfall: c.snowfall,
				pressureMsl: c.pressure_msl,
				surfacePressure: c.surface_pressure,
			},
		};
	}

	// Exposed for tests.
	async pollOnce(): Promise<void> {
		await this.poll();
	}
}
