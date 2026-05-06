import { and, eq, gt } from "drizzle-orm";
import { db } from "../../../db";
import { connectorRules } from "../../../db/schema";
import { logger } from "../../../lib/logger";
import { enqueueEvent } from "../../../queue/event-queue";
import type { BaseConnector, CanonicalEvent } from "../../types";
import { RingBuffer } from "./ring-buffer";

export interface MarketSnapshot {
	price: number | null;
	volume24h: number | null;
	resolved: boolean;
	resolution?: {
		outcome: string | null;
		resolvedBy: string | null;
		finalPrice: number | null;
	};
}

export interface MarketPollerOptions {
	connectorId: string;
	pollIntervalMs?: number;
	maxBufferAgeMs?: number;
	fetchConcurrency?: number;
	/** Injection point for tests — defaults to the real queue. */
	enqueue?: (event: CanonicalEvent) => Promise<void>;
}

const DEFAULT_POLL_INTERVAL_MS = 60_000;
const DEFAULT_MAX_BUFFER_AGE_MS = 60 * 60_000;
const DEFAULT_FETCH_CONCURRENCY = 5;

export abstract class MarketPoller implements BaseConnector {
	protected readonly connectorId: string;
	private readonly pollIntervalMs: number;
	private readonly maxBufferAgeMs: number;
	private readonly fetchConcurrency: number;
	private readonly enqueue: (event: CanonicalEvent) => Promise<void>;

	private timer: ReturnType<typeof setInterval> | null = null;
	private buffers = new Map<string, RingBuffer<MarketSnapshot>>();
	private resolvedEmitted = new Set<string>();
	private polling = false;

	constructor(opts: MarketPollerOptions) {
		this.connectorId = opts.connectorId;
		this.pollIntervalMs = opts.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
		this.maxBufferAgeMs = opts.maxBufferAgeMs ?? DEFAULT_MAX_BUFFER_AGE_MS;
		this.fetchConcurrency = opts.fetchConcurrency ?? DEFAULT_FETCH_CONCURRENCY;
		this.enqueue = opts.enqueue ?? enqueueEvent;
	}

	abstract fetchSnapshot(marketId: string): Promise<MarketSnapshot | null>;

	start(): void {
		void this.poll();
		this.timer = setInterval(() => void this.poll(), this.pollIntervalMs);
	}

	stop(): void {
		if (this.timer) {
			clearInterval(this.timer);
			this.timer = null;
		}
		this.buffers.clear();
		this.resolvedEmitted.clear();
	}

	async poll(now: number = Date.now()): Promise<void> {
		if (this.polling) return;
		this.polling = true;
		try {
			const { trackedMarkets, windowsByMarket } = await this.loadActiveRules();
			if (trackedMarkets.size === 0) return;

			for (const id of [...this.buffers.keys()]) {
				if (!trackedMarkets.has(id)) {
					this.buffers.delete(id);
					this.resolvedEmitted.delete(id);
				}
			}

			const marketIds = [...trackedMarkets];
			for (let i = 0; i < marketIds.length; i += this.fetchConcurrency) {
				const batch = marketIds.slice(i, i + this.fetchConcurrency);
				await Promise.all(
					batch.map((marketId) =>
						this.processMarket(marketId, windowsByMarket.get(marketId), now),
					),
				);
			}
		} finally {
			this.polling = false;
		}
	}

	private async loadActiveRules(): Promise<{
		trackedMarkets: Set<string>;
		windowsByMarket: Map<string, Set<number>>;
	}> {
		const rows = await db
			.select({
				filter: connectorRules.filter,
			})
			.from(connectorRules)
			.where(
				and(
					eq(connectorRules.connectorId, this.connectorId),
					gt(connectorRules.refCount, 0),
				),
			);

		const trackedMarkets = new Set<string>();
		const windowsByMarket = new Map<string, Set<number>>();

		for (const row of rows) {
			const filter = row.filter as Record<string, unknown> | null;
			if (!filter) continue;
			const marketId = filter.market_id;
			if (typeof marketId !== "string") continue;
			trackedMarkets.add(marketId);

			const win = filter.window_seconds;
			if (typeof win === "number" && win > 0) {
				let set = windowsByMarket.get(marketId);
				if (!set) {
					set = new Set();
					windowsByMarket.set(marketId, set);
				}
				set.add(win);
			}
		}

		return { trackedMarkets, windowsByMarket };
	}

	private async processMarket(
		marketId: string,
		windows: Set<number> | undefined,
		now: number,
	): Promise<void> {
		let snapshot: MarketSnapshot | null;
		try {
			snapshot = await this.fetchSnapshot(marketId);
		} catch (err) {
			logger.warn(
				{ err, connectorId: this.connectorId, marketId },
				"MarketPoller: fetch failed",
			);
			return;
		}
		if (!snapshot) return;

		const buf = this.getBuffer(marketId);
		buf.push(now, snapshot);

		if (windows) {
			for (const winSecs of windows) {
				const event = this.buildWindowEvent(marketId, winSecs, buf, now);
				if (event) {
					await this.enqueue(event).catch((err) =>
						logger.error(
							{ err, eventId: event.id },
							"MarketPoller: enqueue window_update failed",
						),
					);
				}
			}
		}

		if (snapshot.resolved && !this.resolvedEmitted.has(marketId)) {
			this.resolvedEmitted.add(marketId);
			const event = this.buildResolutionEvent(marketId, snapshot, now);
			await this.enqueue(event).catch((err) =>
				logger.error(
					{ err, eventId: event.id },
					"MarketPoller: enqueue market_resolved failed",
				),
			);
		}
	}

	private getBuffer(marketId: string): RingBuffer<MarketSnapshot> {
		let buf = this.buffers.get(marketId);
		if (!buf) {
			buf = new RingBuffer<MarketSnapshot>(this.maxBufferAgeMs);
			this.buffers.set(marketId, buf);
		}
		return buf;
	}

	private buildWindowEvent(
		marketId: string,
		windowSeconds: number,
		buf: RingBuffer<MarketSnapshot>,
		now: number,
	): CanonicalEvent | null {
		const latest = buf.latest();
		if (!latest) return null;

		const targetTs = now - windowSeconds * 1000;
		const past = buf.closestBefore(targetTs) ?? buf.oldest();

		const priceChangePct = pctChange(past?.data.price, latest.data.price);
		const volumeChangePct = pctChange(
			past?.data.volume24h,
			latest.data.volume24h,
		);

		return {
			id: `${this.connectorId}-${marketId}-${windowSeconds}-${now}`,
			connectorId: this.connectorId,
			type: "window_update",
			timestamp: new Date(now).toISOString(),
			meta: { market_id: marketId, window_seconds: windowSeconds },
			text: `${this.connectorId} ${marketId}: price ${fmt(priceChangePct)}, volume24h ${fmt(volumeChangePct)} over ${windowSeconds}s`,
			fields: {
				market_id: marketId,
				window_seconds: windowSeconds,
				currentPrice: latest.data.price,
				currentVolume24h: latest.data.volume24h,
				priceChangePct,
				volumeChangePct,
				priceChangePctAbs:
					priceChangePct === null ? null : Math.abs(priceChangePct),
				volumeChangePctAbs:
					volumeChangePct === null ? null : Math.abs(volumeChangePct),
			},
		};
	}

	private buildResolutionEvent(
		marketId: string,
		snapshot: MarketSnapshot,
		now: number,
	): CanonicalEvent {
		const r = snapshot.resolution ?? {
			outcome: null,
			resolvedBy: null,
			finalPrice: null,
		};
		return {
			id: `${this.connectorId}-${marketId}-resolved`,
			connectorId: this.connectorId,
			type: "market_resolved",
			timestamp: new Date(now).toISOString(),
			meta: { market_id: marketId },
			text: `${this.connectorId}: market ${marketId} resolved${r.outcome ? ` — ${r.outcome}` : ""}`,
			fields: {
				market_id: marketId,
				outcome: r.outcome,
				resolvedBy: r.resolvedBy,
				finalPrice: r.finalPrice,
			},
		};
	}
}

function pctChange(
	from: number | null | undefined,
	to: number | null | undefined,
): number | null {
	if (from === null || from === undefined) return null;
	if (to === null || to === undefined) return null;
	if (from === 0) return null;
	return ((to - from) / from) * 100;
}

function fmt(pct: number | null): string {
	if (pct === null) return "n/a";
	return `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;
}
