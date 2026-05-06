import { Queue } from "bullmq";
import { getRedisConnection } from "./connection";
import { logger } from "../lib/logger";
import { QUEUE_NAMES } from "./constants";
import type { CanonicalEvent } from "../connectors/types";
import type { Subscription } from "../db/schema";
import type { MatchResult } from "../engine/matcher";

export interface DeliveryJobData {
	event: CanonicalEvent;
	subscription: Subscription;
	matchResult: MatchResult;
	apiKey: string;
}

let queue: Queue | null = null;

function getQueue(): Queue {
	if (!queue) {
		queue = new Queue(QUEUE_NAMES.DELIVERIES, {
			connection: getRedisConnection(),
			defaultJobOptions: {
				attempts: 3,
				backoff: { type: "exponential", delay: 1_000 },
				removeOnComplete: { count: 1_000 },
				removeOnFail: { count: 5_000 },
			},
		});
	}
	return queue;
}

export async function enqueueDelivery(
	event: CanonicalEvent,
	subscription: Subscription,
	matchResult: MatchResult,
	apiKey: string,
): Promise<void> {
	const jobId = `${event.id}--${subscription.id}`;
	await getQueue().add(
		"deliver",
		{ event, subscription, matchResult, apiKey },
		{ jobId },
	);
	logger.debug(
		{ eventId: event.id, subId: subscription.id },
		"Delivery enqueued",
	);
}

export async function closeDeliveryQueue(): Promise<void> {
	if (queue) {
		await queue.close();
		queue = null;
	}
}
