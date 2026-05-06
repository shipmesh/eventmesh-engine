import { Worker } from "bullmq";
import { getRedisConnection } from "./connection";
import { processEvent } from "../engine/processor";
import { logger } from "../lib/logger";
import { QUEUE_NAMES } from "./constants";
import type { CanonicalEvent } from "../connectors/types";

let worker: Worker | null = null;

export function startEventWorker(): Worker {
	if (worker) return worker;

	worker = new Worker<CanonicalEvent>(
		QUEUE_NAMES.EVENTS,
		async (job) => {
			logger.info(
				{
					jobId: job.id,
					eventId: job.data.id,
					connector: job.data.connectorId,
					attempt: job.attemptsMade + 1,
				},
				"Processing event from queue",
			);
			await processEvent(job.data);
		},
		{
			connection: getRedisConnection(),
			concurrency: 10,
		},
	);

	worker.on("completed", (job) => {
		logger.debug(
			{ jobId: job.id, eventId: job.data.id },
			"Event processed successfully",
		);
	});

	worker.on("failed", (job, err) => {
		logger.error(
			{
				jobId: job?.id,
				eventId: job?.data.id,
				err,
				attempts: job?.attemptsMade,
			},
			"Event processing failed",
		);
	});

	logger.info("Event worker started (concurrency: 10)");
	return worker;
}

export async function stopEventWorker(): Promise<void> {
	if (worker) {
		await worker.close();
		worker = null;
		logger.info("Event worker stopped");
	}
}
