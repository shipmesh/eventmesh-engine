import { env } from "../../../config/env";
import { logger } from "../../../lib/logger";
import type { NewsApiArticle, NewsApiResponse } from "./types";

const TOP_NEWS_URL = "https://api.thenewsapi.com/v1/news/top";

export interface FetchTopNewsParams {
	locale: string;
	publishedAfter: Date;
	limit?: number;
}

// thenewsapi expects published_after as `YYYY-MM-DDTHH:mm:ss` (no fractional seconds, no Z).
function formatPublishedAfter(d: Date): string {
	return d.toISOString().replace(/\.\d{3}Z$/, "");
}

export async function fetchTopNews(
	params: FetchTopNewsParams,
): Promise<NewsApiArticle[] | null> {
	if (!env.NEWSAPI_API_KEY) {
		logger.warn("News: NEWSAPI_API_KEY not set, skipping fetch");
		return null;
	}

	const qs = new URLSearchParams({
		api_token: env.NEWSAPI_API_KEY,
		locale: params.locale,
		published_after: formatPublishedAfter(params.publishedAfter),
	});
	if (params.limit) qs.set("limit", String(params.limit));

	const url = `${TOP_NEWS_URL}?${qs.toString()}`;

	try {
		const res = await fetch(url);
		if (!res.ok) {
			logger.error(
				{ status: res.status, locale: params.locale },
				"News: API request failed",
			);
			return null;
		}
		const json = (await res.json()) as NewsApiResponse;
		if (json.error) {
			logger.error({ error: json.error }, "News: API returned error");
			return null;
		}
		return Array.isArray(json.data) ? json.data : [];
	} catch (err) {
		logger.error({ err, locale: params.locale }, "News: fetch error");
		return null;
	}
}
