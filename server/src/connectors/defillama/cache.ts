import { env } from "../../config/env";
import { logger } from "../../lib/logger";
import { getRedisConnection } from "../../queue/connection";
import { fetchProtocols } from "./api";
import type { CachedProtocol } from "./types";

const REDIS_KEY = "defillama:protocols";
const REDIS_TTL_SECONDS = 6 * 60 * 60; // 6 hours
const REFRESH_MS = 6 * 60 * 60 * 1000;

function normalize(s: string): string {
	return s
		.toLowerCase()
		.replace(/[()-]/g, " ")
		.replace(/[^\w\s]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

function matchScore(query: string, protocol: CachedProtocol): number {
	const qNorm = normalize(query);
	const nameNorm = normalize(protocol.name);
	const slugNorm = normalize(protocol.slug);

	// Exact normalized match against name or slug
	if (nameNorm === qNorm || slugNorm === qNorm) return 1.0;

	const qWords = qNorm.split(" ");
	const nWords = nameNorm.split(" ");

	// All query words appear in name (order-independent)
	const allMatch = qWords.every((qw) => nWords.some((nw) => nw === qw));
	if (allMatch) {
		const coverage = qWords.length / nWords.length;
		return 0.85 + coverage * 0.1;
	}

	// Prefix / substring matches
	if (nameNorm.startsWith(qNorm) || slugNorm.startsWith(qNorm)) return 0.85;
	if (nameNorm.includes(qNorm) || slugNorm.includes(qNorm)) return 0.75;

	// Partial word prefix matching
	const matched = qWords.filter((qw) =>
		nWords.some((nw) => nw.startsWith(qw) || qw.startsWith(nw)),
	);
	if (matched.length === 0) return 0;

	const queryMatch = matched.length / qWords.length;
	const teamCoverage = matched.length / nWords.length;
	return queryMatch * 0.5 + teamCoverage * 0.2;
}

class ProtocolsCache {
	private protocols: CachedProtocol[] = [];
	private bySlug = new Map<string, CachedProtocol>();
	private lastRefresh = 0;
	private loading: Promise<void> | null = null;

	async ensureLoaded(): Promise<void> {
		if (
			this.protocols.length > 0 &&
			Date.now() - this.lastRefresh < REFRESH_MS
		) {
			return;
		}
		if (this.loading) {
			await this.loading;
			return;
		}
		this.loading = this.load();
		try {
			await this.loading;
		} finally {
			this.loading = null;
		}
	}

	private async load(): Promise<void> {
		// Try Redis first
		try {
			const redis = getRedisConnection();
			const raw = await redis.get(REDIS_KEY);
			if (raw) {
				const parsed = JSON.parse(raw) as CachedProtocol[];
				if (Array.isArray(parsed) && parsed.length > 0) {
					this.set(parsed);
					logger.debug(
						{ count: parsed.length },
						"DefiLlama: loaded protocols from Redis",
					);
					return;
				}
			}
		} catch (err) {
			logger.warn({ err }, "DefiLlama: Redis cache read failed");
		}

		// Fallback to API
		const protocols = await fetchProtocols();
		const cached: CachedProtocol[] = protocols
			.filter((p) => p.slug && p.name)
			.map((p) => ({
				slug: p.slug,
				name: p.name,
				category: p.category,
			}));
		this.set(cached);
		await this.writeRedis(cached);
		logger.info(
			{ count: cached.length },
			"DefiLlama: loaded protocols from API",
		);
	}

	private set(list: CachedProtocol[]): void {
		this.protocols = list;
		this.bySlug.clear();
		for (const p of list) this.bySlug.set(p.slug, p);
		this.lastRefresh = Date.now();
	}

	private async writeRedis(list: CachedProtocol[]): Promise<void> {
		try {
			const redis = getRedisConnection();
			await redis.set(REDIS_KEY, JSON.stringify(list), "EX", REDIS_TTL_SECONDS);
		} catch (err) {
			logger.warn({ err }, "DefiLlama: Redis cache write failed");
		}
	}

	/** Called by the connector after each successful poll to keep the cache fresh. */
	async refreshFromList(list: CachedProtocol[]): Promise<void> {
		if (list.length === 0) return;
		this.set(list);
		await this.writeRedis(list);
	}

	getBySlug(slug: string): CachedProtocol | undefined {
		return this.bySlug.get(slug);
	}

	async resolve(query: string): Promise<CachedProtocol | null> {
		await this.ensureLoaded();

		// Fast path — exact slug match
		const trimmed = query.trim();
		const direct =
			this.bySlug.get(trimmed) ?? this.bySlug.get(trimmed.toLowerCase());
		if (direct) return direct;

		let best: CachedProtocol | null = null;
		let bestScore = 0;
		for (const p of this.protocols) {
			const score = matchScore(query, p);
			if (score > bestScore) {
				bestScore = score;
				best = p;
			}
		}

		if (!best || bestScore < env.FUZZY_MATCH_MIN_SCORE) {
			logger.warn(
				{ query, bestScore, bestName: best?.name },
				"DefiLlama: no confident protocol match",
			);
			return null;
		}

		logger.info(
			{ query, slug: best.slug, name: best.name, bestScore },
			"DefiLlama: resolved protocol",
		);
		return best;
	}
}

export const protocolsCache = new ProtocolsCache();
