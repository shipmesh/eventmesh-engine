import { logger } from "../lib/logger";
import { assertResolvesToPublicIp } from "../lib/url-safety";
import { wsRegistry } from "../ws/registry";
import type { WsEventMessage } from "shared";

function minDeliveriesRemaining(bucket: WsEventMessage[]): number | null {
	const nonNull = bucket
		.map((e) => e.deliveries_remaining)
		.filter((x): x is number => x !== null);
	return nonNull.length > 0 ? Math.min(...nonNull) : null;
}

export async function sendWebhook(
	endpoint: string,
	payload: unknown,
	apiKey: string,
): Promise<void> {
	// Defeat DNS rebinding: re-resolve the hostname right before dispatch.
	// The subscription schema already rejected obviously-bad URLs at create
	// time, but a hostname can flip between public and private resolutions.
	await assertResolvesToPublicIp(endpoint);

	const res = await fetch(endpoint, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${apiKey}`,
		},
		body: JSON.stringify(payload),
	});
	if (!res.ok) {
		throw new Error(`Webhook returned ${res.status}`);
	}
}

type SendWebhookFn = typeof sendWebhook;

export class WsBatcher {
	private buckets = new Map<string, WsEventMessage[]>();
	private timers = new Map<string, ReturnType<typeof setTimeout>>();
	private accountIds = new Map<string, string>();
	private windowMs: number;
	private hardCapSize = 100;

	constructor(windowMs: number = 1000) {
		this.windowMs = windowMs;
	}

	add(
		subscriptionId: string,
		accountId: string,
		payload: WsEventMessage,
	): void {
		const bucket = this.buckets.get(subscriptionId) ?? [];
		bucket.push(payload);
		this.buckets.set(subscriptionId, bucket);
		this.accountIds.set(subscriptionId, accountId);

		// Start timer on first item
		if (bucket.length === 1) {
			const timer = setTimeout(() => this.flush(subscriptionId), this.windowMs);
			this.timers.set(subscriptionId, timer);
		}

		// Flush immediately if hard cap reached
		if (bucket.length >= this.hardCapSize) {
			const timer = this.timers.get(subscriptionId);
			if (timer) clearTimeout(timer);
			this.flush(subscriptionId);
		}
	}

	private flush(subscriptionId: string): void {
		const bucket = this.buckets.get(subscriptionId);
		if (!bucket || bucket.length === 0) return;

		const timer = this.timers.get(subscriptionId);
		if (timer) clearTimeout(timer);

		const accountId = this.accountIds.get(subscriptionId);

		this.buckets.delete(subscriptionId);
		this.timers.delete(subscriptionId);
		this.accountIds.delete(subscriptionId);

		if (!accountId) return;
		const ws = wsRegistry.get(accountId);
		if (!ws) return;

		try {
			const batchMessage = {
				op: "events",
				items: bucket,
				deliveries_remaining: minDeliveriesRemaining(bucket),
			};
			ws.send(JSON.stringify(batchMessage));
		} catch (err) {
			logger.warn(
				{ err, subscriptionId, accountId, batchSize: bucket.length },
				"Failed to send WS batch",
			);
		}
	}
}

export class WebhookBatcher {
	private buckets = new Map<string, WsEventMessage[]>();
	private timers = new Map<string, ReturnType<typeof setTimeout>>();
	private promises = new Map<string, Array<() => void>>();
	private rejecters = new Map<string, Array<(err: Error) => void>>();
	private endpoints = new Map<string, { endpoint: string; apiKey: string }>();
	private windowMs: number;
	private hardCapSize = 100;
	private send: SendWebhookFn;

	constructor(windowMs: number = 1000, send: SendWebhookFn = sendWebhook) {
		this.windowMs = windowMs;
		this.send = send;
	}

	add(
		subscriptionId: string,
		endpoint: string,
		apiKey: string,
		payload: WsEventMessage,
	): Promise<void> {
		const bucket = this.buckets.get(subscriptionId) ?? [];
		bucket.push(payload);
		this.buckets.set(subscriptionId, bucket);
		this.endpoints.set(subscriptionId, { endpoint, apiKey });

		// Create promise that resolves when batch flushes
		let resolve: () => void;
		let reject: (err: Error) => void;
		const promise = new Promise<void>((res, rej) => {
			resolve = res;
			reject = rej;
		});

		const resolvers = this.promises.get(subscriptionId) ?? [];
		resolvers.push(resolve!);
		this.promises.set(subscriptionId, resolvers);

		const rejecters = this.rejecters.get(subscriptionId) ?? [];
		rejecters.push(reject!);
		this.rejecters.set(subscriptionId, rejecters);

		// Start timer on first item
		if (bucket.length === 1) {
			const timer = setTimeout(() => this.flush(subscriptionId), this.windowMs);
			this.timers.set(subscriptionId, timer);
		}

		// Flush immediately if hard cap reached
		if (bucket.length >= this.hardCapSize) {
			const timer = this.timers.get(subscriptionId);
			if (timer) clearTimeout(timer);
			this.flush(subscriptionId);
		}

		return promise;
	}

	private async flush(subscriptionId: string): Promise<void> {
		const bucket = this.buckets.get(subscriptionId);
		if (!bucket || bucket.length === 0) return;

		const timer = this.timers.get(subscriptionId);
		if (timer) clearTimeout(timer);

		const resolvers = this.promises.get(subscriptionId) ?? [];
		const rejecters = this.rejecters.get(subscriptionId) ?? [];
		const endpointInfo = this.endpoints.get(subscriptionId);

		this.buckets.delete(subscriptionId);
		this.timers.delete(subscriptionId);
		this.promises.delete(subscriptionId);
		this.rejecters.delete(subscriptionId);
		this.endpoints.delete(subscriptionId);

		if (!endpointInfo) {
			const error = new Error("Missing endpoint info for subscription");
			rejecters.forEach((reject) => reject(error));
			return;
		}

		try {
			const batchMessage = {
				op: "events",
				items: bucket,
				deliveries_remaining: minDeliveriesRemaining(bucket),
			};

			await this.send(
				endpointInfo.endpoint,
				batchMessage,
				endpointInfo.apiKey,
			);
			resolvers.forEach((resolve) => resolve());
		} catch (err) {
			const error = err instanceof Error ? err : new Error(String(err));
			rejecters.forEach((reject) => reject(error));
		}
	}
}

export const wsBatcher = new WsBatcher();
export const webhookBatcher = new WebhookBatcher();
