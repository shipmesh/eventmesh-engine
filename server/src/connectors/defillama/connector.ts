import { gt } from "drizzle-orm";
import { db } from "../../db";
import { connectorRules } from "../../db/schema";
import { logger } from "../../lib/logger";
import { enqueueEvent } from "../../queue/event-queue";
import type { BaseConnector, CanonicalEvent } from "../types";
import { fetchProtocols } from "./api";
import { protocolsCache } from "./cache";
import type { DefiLlamaProtocol } from "./types";

const POLL_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes — TVL doesn't move fast
const SEEN_IDS_CAP = 5000;

export class DefiLlamaConnector implements BaseConnector {
	private seenIds = new Set<string>();
	private timer: ReturnType<typeof setInterval> | null = null;
	private polling = false;

	start(): void {
		void this.poll();
		this.timer = setInterval(() => void this.poll(), POLL_INTERVAL_MS);
	}

	stop(): void {
		if (this.timer) {
			clearInterval(this.timer);
			this.timer = null;
		}
	}

	private async poll(): Promise<void> {
		if (this.polling) return;
		this.polling = true;

		try {
			const tracked = await this.loadTrackedSlugs();

			let protocols: DefiLlamaProtocol[];
			try {
				protocols = await fetchProtocols();
			} catch (err) {
				logger.error({ err }, "DefiLlama: fetch error");
				return;
			}

			if (protocols.length === 0) return;

			// Refresh cache so the normalizer/validator see the latest list.
			await protocolsCache.refreshFromList(
				protocols
					.filter((p) => p.slug && p.name)
					.map((p) => ({
						slug: p.slug,
						name: p.name,
						category: p.category,
					})),
			);

			if (tracked.size === 0) return;

			logger.info(
				{ tracked: tracked.size, protocols: protocols.length },
				"DefiLlama: polled protocols",
			);

			const now = Date.now();
			for (const p of protocols) {
				if (!tracked.has(p.slug)) continue;
				const event = this.normalize(p, now);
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
						"DefiLlama: failed to enqueue event",
					);
				});
			}
		} finally {
			this.polling = false;
		}
	}

	private async loadTrackedSlugs(): Promise<Set<string>> {
		const rows = await db
			.select({ filter: connectorRules.filter })
			.from(connectorRules)
			.where(gt(connectorRules.refCount, 0));

		const slugs = new Set<string>();
		for (const row of rows) {
			const filter = row.filter as Record<string, unknown> | null;
			if (!filter) continue;
			const slug = filter.protocol;
			if (typeof slug === "string" && slug.length > 0) slugs.add(slug);
		}
		return slugs;
	}

	private normalize(p: DefiLlamaProtocol, now: number): CanonicalEvent | null {
		if (p.tvl === null || p.tvl === undefined) return null;

		const change1h = p.change_1h ?? 0;
		const change1d = p.change_1d ?? 0;
		const change7d = p.change_7d ?? 0;

		// Bucket the id by poll cycle so we don't spam duplicates,
		// but still re-emit on every poll interval.
		const bucket = Math.floor(now / POLL_INTERVAL_MS);
		const id = `defillama-${p.slug}-${bucket}`;

		return {
			id,
			connectorId: "defillama",
			type: "tvl_update",
			timestamp: new Date(now).toISOString(),
			meta: { protocol: p.slug, category: p.category, chain: p.chain },
			text: `${p.name} TVL: $${formatCompact(p.tvl)} (1h ${fmt(change1h)}, 1d ${fmt(change1d)}, 7d ${fmt(change7d)})`,
			fields: {
				protocol: p.slug,
				protocolName: p.name,
				category: p.category,
				chain: p.chain,
				tvl: p.tvl,
				change1h,
				change1d,
				change7d,
				change1hAbs: Math.abs(change1h),
				change1dAbs: Math.abs(change1d),
				change7dAbs: Math.abs(change7d),
			},
		};
	}
}

function fmt(pct: number): string {
	return `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;
}

function formatCompact(n: number): string {
	const abs = Math.abs(n);
	if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
	if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
	if (abs >= 1e3) return `${(n / 1e3).toFixed(2)}K`;
	return n.toFixed(2);
}
