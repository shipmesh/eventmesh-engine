import { Queue } from "bullmq";
import { getRedisConnection } from "./connection";
import { logger } from "../lib/logger";
import { QUEUE_NAMES } from "./constants";
import type { CanonicalEvent } from "../connectors/types";

let queue: Queue | null = null;

function getQueue(): Queue {
	if (!queue) {
		queue = new Queue(QUEUE_NAMES.EVENTS, {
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

export async function enqueueEvent(event: CanonicalEvent): Promise<void> {
	await getQueue().add(event.connectorId, event, {
		jobId: event.id,
	});
	logger.debug(
		{ eventId: event.id, connector: event.connectorId },
		"Event enqueued",
	);
}

export async function closeEventQueue(): Promise<void> {
	if (queue) {
		await queue.close();
		queue = null;
	}
}
