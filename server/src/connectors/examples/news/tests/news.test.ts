import { beforeAll, describe, expect, it } from "bun:test";
import { env } from "../../../../config/env";
import { runMigrations } from "../../../../db/migrate";
import { fetchTopNews } from "../api";
import { NewsConnector } from "../connector";

beforeAll(async () => {
	await runMigrations();
});

const hasKey = !!env.NEWSAPI_API_KEY;
const apiDescribe = hasKey ? describe : describe.skip;

apiDescribe("thenewsapi top news (real network)", () => {
	it("returns articles for the us locale within a recent window", async () => {
		const publishedAfter = new Date(Date.now() - 24 * 60 * 60_000);
		const articles = await fetchTopNews({
			locale: "us",
			publishedAfter,
		});
		expect(articles).not.toBeNull();
		expect(Array.isArray(articles)).toBe(true);
		// thenewsapi top endpoint returns at least one article in any 24h window for "us".
		expect(articles!.length).toBeGreaterThan(0);
		const first = articles![0]!;
		expect(typeof first.uuid).toBe("string");
		expect(typeof first.title).toBe("string");
		expect(typeof first.snippet).toBe("string");
		expect(typeof first.url).toBe("string");
		expect(typeof first.published_at).toBe("string");
	}, 30_000);
});

describe("fetchTopNews without API key", () => {
	it("returns null when NEWSAPI_API_KEY is missing", async () => {
		if (hasKey) return; // can't test missing-key path when one is configured
		const result = await fetchTopNews({
			locale: "us",
			publishedAfter: new Date(),
		});
		expect(result).toBeNull();
	});
});

describe("NewsConnector lifecycle", () => {
	it("starts and stops without throwing", () => {
		const connector = new NewsConnector();
		// start() will kick off an async poll; stop() before the timer fires.
		connector.start();
		connector.stop();
	});
});
