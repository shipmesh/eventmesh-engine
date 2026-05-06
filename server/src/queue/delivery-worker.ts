import { Worker } from "bullmq";
import { eq } from "drizzle-orm";
import { getRedisConnection } from "./connection";
import { buildEventPayload, deliver, retryWebhook } from "../engine/delivery";
import { db } from "../db";
import { subscriptions } from "../db/schema";
import { logger } from "../lib/logger";
import { QUEUE_NAMES } from "./constants";
import type { DeliveryJobData } from "./delivery-queue";

let worker: Worker | null = null;

export function startDeliveryWorker(): Worker {
	if (worker) return worker;

	worker = new Worker<DeliveryJobData>(
		QUEUE_NAMES.DELIVERIES,
		async (job) => {
			const { event, subscription, matchResult, apiKey } = job.data;
			logger.info(
				{
					jobId: job.id,
					eventId: event.id,
					subId: subscription.id,
					attempt: job.attemptsMade + 1,
				},
				"Processing delivery from queue",
			);

			if (job.attemptsMade === 0) {
				await deliver(event, subscription, matchResult, apiKey);
			} else {
				const content = event.text ?? `Event: ${event.type}`;
				const sources = [{ connector_id: event.connectorId, ...event.meta }];

				const [currentSub] = await db
					.select({ deliveryCount: subscriptions.deliveryCount })
					.from(subscriptions)
					.where(eq(subscriptions.id, subscription.id));

				const deliveryCount =
					currentSub?.deliveryCount ?? subscription.deliveryCount;
				const deliveriesRemaining =
					subscription.limit !== null
						? Math.max(0, subscription.limit - deliveryCount)
						: null;

				const payload = buildEventPayload(
					subscription,
					matchResult,
					content,
					sources,
					deliveriesRemaining,
				);
				await retryWebhook(subscription, payload, apiKey);
			}
		},
		{
			connection: getRedisConnection(),
			concurrency: 100,
		},
	);

	worker.on("completed", (job) => {
		logger.debug({ jobId: job.id }, "Delivery completed");
	});

	worker.on("failed", (job, err) => {
		logger.error(
			{ jobId: job?.id, err, attempts: job?.attemptsMade },
			"Delivery failed",
		);
	});

	logger.info("Delivery worker started (concurrency: 100)");
	return worker;
}

export async function stopDeliveryWorker(): Promise<void> {
	if (worker) {
		await worker.close();
		worker = null;
		logger.info("Delivery worker stopped");
	}
}
