import { eq, gt } from "drizzle-orm";
import { db } from "../../../db";
import { connectorRules } from "../../../db/schema";
import { enqueueEvent } from "../../../queue/event-queue";
import { logger } from "../../../lib/logger";
import { env } from "../../../config/env";
import type { BaseConnector, CanonicalEvent } from "../../types";

const POLL_INTERVAL_MS = 15_000; // every 15 seconds
const SEEN_IDS_CAP = 5000;
const API_URL = "https://min-api.cryptocompare.com/data/pricemultifull";

interface CryptoCompareRaw {
	PRICE: number;
	LASTUPDATE: number;
	CHANGE24HOUR: number;
	CHANGEPCT24HOUR: number;
	HIGH24HOUR: number;
	LOW24HOUR: number;
	VOLUME24HOUR: number;
	MKTCAP: number;
	SUPPLY: number;
}

export class CryptoPricesConnector implements BaseConnector {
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

	private async poll(): Promise<void> {
		if (!env.CRYPTOCOMPARE_API_KEY) {
			logger.warn("CryptoPrices: CRYPTOCOMPARE_API_KEY not set, skipping poll");
			return;
		}

		// Query active rules to determine which symbols to fetch
		const activeRules = await db
			.select({ filter: connectorRules.filter })
			.from(connectorRules)
			.where(gt(connectorRules.refCount, 0));

		const symbols = new Set<string>();
		for (const rule of activeRules) {
			const filter = rule.filter as Record<string, unknown> | null;
			if (filter && typeof filter === "object") {
				// Check connectorId match by querying with it
				const symbol = filter.symbol;
				if (typeof symbol === "string") {
					symbols.add(symbol.toUpperCase());
				}
			}
		}

		if (symbols.size === 0) {
			logger.debug("CryptoPrices: no active symbols, skipping poll");
			return;
		}

		const fsyms = [...symbols].join(",");

		let rawData: Record<string, CryptoCompareRaw>;
		try {
			const url = `${API_URL}?fsyms=${fsyms}&tsyms=USD`;
			const res = await fetch(url, {
				headers: {
					Authorization: `Apikey ${env.CRYPTOCOMPARE_API_KEY}`,
				},
			});
			if (!res.ok) {
				const body = await res.text().catch(() => "");
				logger.error(
					{ status: res.status, body: body.slice(0, 500) },
					"CryptoPrices: poll failed",
				);
				return;
			}
			const json = (await res.json()) as {
				Response?: string;
				Message?: string;
				RAW?: Record<string, { USD?: CryptoCompareRaw }>;
			};
			if (!json.RAW) {
				logger.warn(
					{
						response: json.Response,
						message: json.Message,
						fsyms,
					},
					"CryptoPrices: no RAW data in response",
				);
				return;
			}
			rawData = {};
			for (const [sym, data] of Object.entries(json.RAW)) {
				if (data.USD) {
					rawData[sym] = data.USD;
				}
			}
		} catch (err) {
			logger.error({ err }, "CryptoPrices: fetch error");
			return;
		}

		logger.info(
			{ symbols: Object.keys(rawData) },
			"CryptoPrices: polled prices",
		);

		for (const [symbol, raw] of Object.entries(rawData)) {
			const event = this.normalize(symbol, raw);
			if (!event) continue;
			if (this.seenIds.has(event.id)) continue;

			if (this.seenIds.size >= SEEN_IDS_CAP) {
				const oldest = this.seenIds.values().next().value;
				if (oldest) this.seenIds.delete(oldest);
			}
			this.seenIds.add(event.id);

			enqueueEvent(event).catch((err) => {
				logger.error({ err, eventId: event.id }, "Failed to enqueue event");
			});
		}
	}

	private normalize(
		symbol: string,
		raw: CryptoCompareRaw,
	): CanonicalEvent | null {
		const timestamp = raw.LASTUPDATE;
		if (!timestamp) return null;

		const id = `cryptoprices-${symbol}-${timestamp}`;
		const changePct = raw.CHANGEPCT24HOUR ?? 0;

		return {
			id,
			connectorId: "cryptoprices",
			type: "price_update",
			timestamp: new Date(timestamp * 1000).toISOString(),
			meta: { symbol },
			text: `${symbol} price: $${raw.PRICE} (24h: ${changePct > 0 ? "+" : ""}${changePct.toFixed(2)}%)`,
			fields: {
				symbol,
				price: raw.PRICE,
				change24h: raw.CHANGE24HOUR,
				changePct24h: raw.CHANGEPCT24HOUR,
				high24h: raw.HIGH24HOUR,
				low24h: raw.LOW24HOUR,
				volume24h: raw.VOLUME24HOUR,
				mktcap: raw.MKTCAP,
				supply: raw.SUPPLY,
			},
		};
	}
}
