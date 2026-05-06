import { eq, sql } from "drizzle-orm";
import { env } from "../config/env";
import { getConnectorNormalizers } from "../connectors/registry";
import type { CanonicalEvent, ConnectorNormalizer } from "../connectors/types";
import { db } from "../db";
import { accounts, subscriptions } from "../db/schema";
import { embedText } from "../lib/embeddings";
import { logger } from "../lib/logger";
import { enqueueDelivery } from "../queue/delivery-queue";
import { runMatcher } from "./matcher";

export async function processEvent(event: CanonicalEvent): Promise<void> {
	const connectorNormalizers: Record<string, ConnectorNormalizer> =
		getConnectorNormalizers(env);

	// Find active subscriptions that reference this connector
	const candidates = await db
		.select()
		.from(subscriptions)
		.where(
			sql`${subscriptions.status} = 'active'
				AND ${subscriptions.deletedAt} IS NULL
				AND ${subscriptions.connectors} @> ${JSON.stringify([{ connector_id: event.connectorId }])}::jsonb`,
		);

	// Lazily computed once per event if any semantic sub is encountered
	let eventEmbedding: number[] | null = null;

	for (const sub of candidates) {
		// Check connector-level filter: every key in the connector config's filter
		// must match the corresponding value in event.meta
		const subConnectors = sub.connectors as Array<{
			connector_id: string;
			filter: Record<string, unknown>;
		}>;

		const connectorConfig = subConnectors.find(
			(c) => c.connector_id === event.connectorId,
		);
		if (!connectorConfig) continue;

		const filterMatches = Object.entries(connectorConfig.filter)
			.filter(([key]) => !key.startsWith("_"))
			.every(([key, val]) => {
				const metaVal = event.meta[key];
				if (Array.isArray(metaVal)) return metaVal.includes(val);
				return metaVal === val;
			});
		if (!filterMatches) continue;

		const matcher = sub.matcher as { type: string };
		if (matcher.type === "semantic" && event.text && !eventEmbedding) {
			try {
				eventEmbedding = await embedText(event.text);
			} catch (err) {
				logger.warn(
					{ err },
					"Failed to embed event text for semantic matching",
				);
			}
		}

		// Apply normalizer preprocessMatcher if connector has one
		const normalizer = connectorNormalizers[event.connectorId];
		let subForMatching = sub;
		if (normalizer?.preprocessMatcher && matcher) {
			const matcherConfig =
				(matcher as { config?: Record<string, unknown> }).config ?? {};
			const rewrittenConfig = normalizer.preprocessMatcher(
				event,
				matcherConfig,
			);
			subForMatching = {
				...sub,
				matcher: { ...matcher, config: rewrittenConfig },
			};
		}

		const result = runMatcher(event, subForMatching, eventEmbedding);
		if (!result?.matched) continue;

		logger.info(
			{ subId: sub.id, eventId: event.id, type: result.type },
			"Event matched subscription",
		);

		const [account] = await db
			.select({ apiKey: accounts.apiKey })
			.from(accounts)
			.where(eq(accounts.id, sub.accountId));

		await enqueueDelivery(event, sub, result, account?.apiKey ?? "");
	}
}
