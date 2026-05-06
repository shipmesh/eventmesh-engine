import { gt } from "drizzle-orm";
import { db } from "../../../db";
import { connectorRules } from "../../../db/schema";
import { logger } from "../../../lib/logger";
import { enqueueEvent } from "../../../queue/event-queue";
import type { BaseConnector, CanonicalEvent } from "../../types";
import { fetchTopNews } from "./api";
import type { NewsApiArticle } from "./types";

const POLL_INTERVAL_MS = 5 * 60_000; // 5 minutes
const INITIAL_LOOKBACK_MS = 30 * 60_000; // first run looks back 30 minutes
const SEEN_IDS_CAP = 5000;
const DEFAULT_LOCALE = "us";

export class NewsConnector implements BaseConnector {
	private seenIds = new Set<string>();
	private timer: ReturnType<typeof setInterval> | null = null;
	private lastPolledAt = new Map<string, Date>();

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

	private async collectLocales(): Promise<string[]> {
		const rules = await db
			.select({ filter: connectorRules.filter })
			.from(connectorRules)
			.where(gt(connectorRules.refCount, 0));

		const locales = new Set<string>();
		for (const rule of rules) {
			const filter = rule.filter as Record<string, unknown> | null;
			const raw = filter && typeof filter === "object" ? filter.locale : null;
			const locale =
				typeof raw === "string" && raw.trim().length > 0
					? raw.trim().toLowerCase()
					: DEFAULT_LOCALE;
			locales.add(locale);
		}
		if (locales.size === 0) locales.add(DEFAULT_LOCALE);
		return [...locales];
	}

	private async poll(): Promise<void> {
		let locales: string[];
		try {
			locales = await this.collectLocales();
		} catch (err) {
			logger.error({ err }, "News: failed to load active rules");
			return;
		}

		const pollStart = new Date();
		logger.info({ locales }, "News: polling");

		await Promise.all(
			locales.map((locale) => this.pollLocale(locale, pollStart)),
		);
	}

	private async pollLocale(locale: string, pollStart: Date): Promise<void> {
		const publishedAfter =
			this.lastPolledAt.get(locale) ??
			new Date(pollStart.getTime() - INITIAL_LOOKBACK_MS);

		const articles = await fetchTopNews({ locale, publishedAfter });
		// Advance the watermark even on null/empty so we don't re-fetch the same window forever.
		this.lastPolledAt.set(locale, pollStart);

		if (!articles || articles.length === 0) return;

		logger.info({ locale, count: articles.length }, "News: received articles");

		for (const article of articles) {
			const event = this.toEvent(locale, article);
			if (!event) continue;
			if (this.seenIds.has(event.id)) continue;
			if (this.seenIds.size >= SEEN_IDS_CAP) {
				const oldest = this.seenIds.values().next().value;
				if (oldest) this.seenIds.delete(oldest);
			}
			this.seenIds.add(event.id);

			enqueueEvent(event).catch((err) => {
				logger.error(
					{ err, eventId: event.id },
					"Failed to enqueue news event",
				);
			});
		}
	}

	private toEvent(
		locale: string,
		article: NewsApiArticle,
	): CanonicalEvent | null {
		if (!article.uuid) return null;

		const id = `news-${article.uuid}`;
		const timestamp = article.published_at
			? new Date(article.published_at).toISOString()
			: new Date().toISOString();

		const title = article.title ?? "";
		const snippet = article.snippet ?? article.description ?? "";
		const text = `Title: ${title}. Snippet: ${snippet}. Source: ${article.source ?? null}`;

		return {
			id,
			connectorId: "news",
			type: "news_article",
			timestamp,
			meta: {
				locale: article.locale ?? locale,
				source: article.source ?? null,
				categories: article.categories ?? [],
				language: article.language ?? null,
				url: article.url ?? null,
			},
			text,
			fields: null,
		};
	}

	// Exposed for tests.
	async pollOnce(): Promise<void> {
		await this.poll();
	}
}
