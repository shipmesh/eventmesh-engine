import { enqueueEvent } from "../../../queue/event-queue";
import { logger } from "../../../lib/logger";
import { env } from "../../../config/env";
import type { BaseConnector, CanonicalEvent } from "../../types";

const POLL_INTERVAL_MS = 60_000; // every 1 minute
const SEEN_IDS_CAP = 5000;
const API_URL = "https://min-api.cryptocompare.com/data/v2/news/?lang=EN";

interface CryptoCompareArticle {
	id?: string | number;
	url?: string;
	title?: string;
	body?: string;
	published_on?: number;
	source?: string;
	categories?: string;
}

export class CoinDeskConnector implements BaseConnector {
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
			logger.warn("CoinDesk: CRYPTOCOMPARE_API_KEY not set, skipping poll");
			return;
		}

		let articles: CryptoCompareArticle[];
		try {
			const res = await fetch(
				`${API_URL}&api_key=${env.CRYPTOCOMPARE_API_KEY}`,
			);
			if (!res.ok) {
				logger.error({ status: res.status }, "CoinDesk: poll failed");
				return;
			}
			const json = (await res.json()) as { Data?: CryptoCompareArticle[] };
			articles = Array.isArray(json.Data) ? json.Data : [];
		} catch (err) {
			logger.error({ err }, "CoinDesk: fetch error");
			return;
		}

		logger.info({ count: articles.length }, "CoinDesk: polled articles");

		for (const article of articles) {
			const event = this.normalize(article);
			if (!event) continue;
			if (this.seenIds.has(event.id)) continue;

			// Cap seen IDs set size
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

	private normalize(article: CryptoCompareArticle): CanonicalEvent | null {
		const rawId = article.id ?? article.url;
		if (!rawId) return null;

		const id = `coindesk-${rawId}`;
		const title = article.title ?? "";
		const body = article.body ?? "";
		const publishedOn = article.published_on;
		const source = article.source ?? "n/a";

		return {
			id,
			connectorId: "coindesk",
			type: "news_article",
			timestamp: publishedOn
				? new Date(publishedOn * 1000).toISOString()
				: new Date().toISOString(),
			meta: {
				source: article.source ?? null,
				url: article.url ?? null,
				categories: article.categories ?? null,
			},
			text: `${title}. ${body}. Source: ${source}`,
			fields: null,
		};
	}
}
