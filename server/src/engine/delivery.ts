import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { deliveries, subscriptions } from "../db/schema";
import { logger } from "../lib/logger";
import { deactivateConnectorRules } from "../domains/subscriptions/service";
import { wsBatcher, webhookBatcher, sendWebhook } from "./delivery-batcher";
import type { CanonicalEvent } from "../connectors/types";
import type { Subscription } from "../db/schema";
import type { MatchResult } from "./matcher";
import type { WsEventMessage } from "shared";

export function buildEventPayload(
	sub: Subscription,
	matchResult: MatchResult,
	content: string,
	sources: WsEventMessage["sources"],
	deliveriesRemaining: number | null,
): WsEventMessage {
	return {
		op: "event",
		subscription_id: sub.id,
		content,
		sources,
		match_type: matchResult.type as WsEventMessage["match_type"],
		similarity: matchResult.similarity,
		deliveries_remaining: deliveriesRemaining,
	};
}

export async function retryWebhook(
	sub: Subscription,
	payload: WsEventMessage,
	apiKey: string,
): Promise<void> {
	if (sub.deliveryMethod !== "webhook" || !sub.deliveryEndpoint) return;
	const batchMessage = {
		op: "events",
		items: [payload],
		deliveries_remaining: payload.deliveries_remaining,
	};
	await sendWebhook(sub.deliveryEndpoint, batchMessage, apiKey);
}

export async function deliver(
	event: CanonicalEvent,
	sub: Subscription,
	matchResult: MatchResult,
	apiKey: string,
): Promise<WsEventMessage | null> {
	const content = event.text ?? `Event: ${event.type}`;
	const sources = [{ connector_id: event.connectorId, ...event.meta }];

	const subsToDeactivate: Subscription[] = [];
	let deliveryCountAfter = sub.deliveryCount;

	// Record delivery + update subscription count.
	await db.transaction(async (tx) => {
		await tx.insert(deliveries).values({
			subscriptionId: sub.id,
			eventId: event.id,
			content,
			sources,
			matchType: matchResult.type,
			similarity: matchResult.similarity,
		});

		// Atomic increment; use RETURNING for accurate limit check under concurrency
		const [updatedSub] = await tx
			.update(subscriptions)
			.set({ deliveryCount: sql`${subscriptions.deliveryCount} + 1` })
			.where(eq(subscriptions.id, sub.id))
			.returning({ deliveryCount: subscriptions.deliveryCount });

		if (!updatedSub) throw new Error("Subscription not found");
		deliveryCountAfter = updatedSub.deliveryCount;

		const hitLimit =
			sub.limit !== null && updatedSub.deliveryCount >= sub.limit;

		if (hitLimit) {
			await tx
				.update(subscriptions)
				.set({ status: "expired" })
				.where(eq(subscriptions.id, sub.id));
			subsToDeactivate.push(sub);
		}
	});

	// Deactivate connector rules for expired/paused subscriptions (outside transaction)
	for (const s of subsToDeactivate) {
		try {
			await deactivateConnectorRules(s);
		} catch (err) {
			logger.error(
				{ err, subId: s.id },
				"Failed to deactivate connector rules after delivery",
			);
		}
	}

	const deliveriesRemaining =
		sub.limit !== null ? Math.max(0, sub.limit - deliveryCountAfter) : null;

	const eventPayload = buildEventPayload(
		sub,
		matchResult,
		content,
		sources,
		deliveriesRemaining,
	);

	// Push to WS session via batcher (best-effort, fire-and-forget)
	wsBatcher.add(sub.id, sub.accountId, eventPayload);

	// Deliver via webhook batcher — throws on failure so BullMQ retries the job
	if (sub.deliveryMethod === "webhook" && sub.deliveryEndpoint) {
		await webhookBatcher.add(
			sub.id,
			sub.deliveryEndpoint,
			apiKey,
			eventPayload,
		);
	}

	return eventPayload;
}
