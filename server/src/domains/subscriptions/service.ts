import { eq, and, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { db } from "../../db";
import {
	subscriptions,
	connectors,
	tags,
	connectorRules,
} from "../../db/schema";
import { notDeleted } from "../../db/soft-delete";
import { connectorManager } from "../../connectors/manager";
import { logger } from "../../lib/logger";
import { compile } from "./compiler";
import type { CreateSubscriptionInput } from "./types";
import type { Subscription } from "../../db/schema";

export function toDto(sub: Subscription) {
	return {
		id: sub.id,
		rawIntent: sub.rawIntent,
		connectors: sub.connectors as Array<{
			connector_id: string;
			filter: Record<string, unknown>;
		}>,
		matcher: sub.matcher as { type: string; config: Record<string, unknown> },
		tags: sub.tags,
		sensitivity: sub.sensitivity,
		limit: sub.limit,
		deliveryCount: sub.deliveryCount,
		deliveryMethod: sub.deliveryMethod,
		deliveryEndpoint: sub.deliveryEndpoint,
		status: sub.status,
		createdAt: sub.createdAt.toISOString(),
	};
}

function normalizeFilter(filter: Record<string, unknown>): string {
	return JSON.stringify(Object.fromEntries(Object.entries(filter).sort()));
}

async function activateConnectorRules(sub: Subscription): Promise<void> {
	const subConnectors = sub.connectors as Array<{
		connector_id: string;
		filter: Record<string, unknown>;
	}>;

	logger.info(
		{
			subId: sub.id,
			connectorCount: subConnectors.length,
			connectors: subConnectors.map((c) => c.connector_id),
		},
		"[activateConnectorRules] start",
	);

	for (const { connector_id, filter } of subConnectors) {
		const normalizedFilter = normalizeFilter(filter);

		logger.info(
			{ subId: sub.id, connector_id, filter, normalizedFilter },
			"[activateConnectorRules] looking up connector rule",
		);

		// Find existing rule with same connectorId + filter (JSONB comparison is key-order-independent)
		const [existing] = await db
			.select()
			.from(connectorRules)
			.where(
				and(
					eq(connectorRules.connectorId, connector_id),
					sql`${connectorRules.filter} = ${normalizedFilter}::jsonb`,
				),
			);

		if (existing) {
			const newRefCount = existing.refCount + 1;
			logger.info(
				{
					subId: sub.id,
					connector_id,
					ruleId: existing.id,
					prevRefCount: existing.refCount,
					newRefCount,
				},
				"[activateConnectorRules] incrementing ref_count on existing rule",
			);
			await db
				.update(connectorRules)
				.set({ refCount: newRefCount, deactivatedAt: null })
				.where(eq(connectorRules.id, existing.id));

			// Re-activate connector if it was dormant (refCount was 0 → connector was stopped)
			if (existing.refCount === 0) {
				connectorManager.activate(connector_id);
			}
		} else {
			logger.info(
				{ subId: sub.id, connector_id, normalizedFilter },
				"[activateConnectorRules] no existing rule — inserting new rule with refCount=1 and activating connector",
			);
			await db.insert(connectorRules).values({
				connectorId: connector_id,
				filter: JSON.parse(normalizedFilter),
				refCount: 1,
				deactivatedAt: null,
			});
			connectorManager.activate(connector_id);
		}

		// Notify lifecycle hooks (e.g. Alchemy webhook registration)
		await connectorManager.notifyRuleActivated(connector_id, filter);
	}

	logger.info({ subId: sub.id }, "[activateConnectorRules] done");
}

async function ensureConnectorHooks(sub: Subscription): Promise<void> {
	const subConnectors = sub.connectors as Array<{
		connector_id: string;
		filter: Record<string, unknown>;
	}>;

	for (const { connector_id, filter } of subConnectors) {
		connectorManager.activate(connector_id);
		await connectorManager.notifyRuleActivated(connector_id, filter);
	}

	logger.info({ subId: sub.id }, "[ensureConnectorHooks] done");
}

export async function deactivateConnectorRules(
	sub: Subscription,
): Promise<void> {
	const subConnectors = sub.connectors as Array<{
		connector_id: string;
		filter: Record<string, unknown>;
	}>;

	logger.info(
		{
			subId: sub.id,
			connectorCount: subConnectors.length,
			connectors: subConnectors.map((c) => c.connector_id),
		},
		"[deactivateConnectorRules] start",
	);

	for (const { connector_id, filter } of subConnectors) {
		const normalizedFilter = normalizeFilter(filter);

		logger.info(
			{ subId: sub.id, connector_id, filter, normalizedFilter },
			"[deactivateConnectorRules] looking up connector rule",
		);

		const [existing] = await db
			.select()
			.from(connectorRules)
			.where(
				and(
					eq(connectorRules.connectorId, connector_id),
					sql`${connectorRules.filter} = ${normalizedFilter}::jsonb`,
				),
			);

		if (!existing) {
			logger.warn(
				{ subId: sub.id, connector_id, normalizedFilter },
				"[deactivateConnectorRules] NO RULE FOUND — ref_count not decremented (this is the bug if it happens)",
			);
			continue;
		}

		const newRefCount = existing.refCount - 1;

		logger.info(
			{
				subId: sub.id,
				connector_id,
				ruleId: existing.id,
				prevRefCount: existing.refCount,
				newRefCount,
			},
			"[deactivateConnectorRules] found rule",
		);

		if (newRefCount <= 0) {
			logger.info(
				{ subId: sub.id, connector_id, ruleId: existing.id },
				"[deactivateConnectorRules] refCount reaching 0 — marking rule as deactivated and deactivating connector",
			);
			await db
				.update(connectorRules)
				.set({ refCount: 0, deactivatedAt: new Date() })
				.where(eq(connectorRules.id, existing.id));
			await connectorManager.deactivate(connector_id);
		} else {
			logger.info(
				{ subId: sub.id, connector_id, ruleId: existing.id, newRefCount },
				"[deactivateConnectorRules] decrementing ref_count",
			);
			await db
				.update(connectorRules)
				.set({ refCount: newRefCount })
				.where(eq(connectorRules.id, existing.id));
		}

		// Notify lifecycle hooks (e.g. Alchemy webhook removal)
		await connectorManager.notifyRuleDeactivated(connector_id, filter);
	}

	logger.info({ subId: sub.id }, "[deactivateConnectorRules] done");
}

export const subscriptionService = {
	async create(accountId: string, body: CreateSubscriptionInput) {
		const allConnectors = await db.select().from(connectors);
		const allTags = await db.select().from(tags);

		const { compiled, embedding } = await compile(
			body.intent,
			body.sensitivity,
			allConnectors,
			allTags,
		);

		const status = body.isActive ? "active" : "paused";

		const [sub] = await db
			.insert(subscriptions)
			.values({
				accountId,
				rawIntent: body.intent,
				connectors: compiled.connectors,
				matcher: compiled.matcher,
				tags: compiled.tags,
				sensitivity: compiled.sensitivity,
				embedding,
				limit: body.limit ?? 5,
				deliveryMethod: body.webhook ? "webhook" : "websocket",
				deliveryEndpoint: body.webhook ?? null,
				status,
			})
			.returning();

		if (status === "active") {
			await activateConnectorRules(sub!);
		}

		return sub!;
	},

	async list(accountId: string) {
		return db
			.select()
			.from(subscriptions)
			.where(
				and(eq(subscriptions.accountId, accountId), notDeleted(subscriptions)),
			)
			.orderBy(subscriptions.createdAt);
	},

	async getById(accountId: string, id: string) {
		const [sub] = await db
			.select()
			.from(subscriptions)
			.where(
				and(
					eq(subscriptions.id, id),
					eq(subscriptions.accountId, accountId),
					notDeleted(subscriptions),
				),
			);
		if (!sub) {
			throw new HTTPException(404, { message: "Subscription not found" });
		}
		return sub;
	},

	async pause(accountId: string, id: string) {
		const existing = await subscriptionService.getById(accountId, id);
		const wasActive = existing.status === "active";

		logger.info(
			{ subId: id, accountId, currentStatus: existing.status, wasActive },
			"[pause] called",
		);

		const [sub] = await db
			.update(subscriptions)
			.set({ status: "paused" })
			.where(
				and(eq(subscriptions.id, id), eq(subscriptions.accountId, accountId)),
			)
			.returning();

		if (wasActive) {
			logger.info(
				{ subId: id },
				"[pause] was active — calling deactivateConnectorRules",
			);
			await deactivateConnectorRules(sub!);
		} else {
			logger.info(
				{ subId: id, currentStatus: existing.status },
				"[pause] was NOT active — skipping deactivateConnectorRules",
			);
		}

		return sub!;
	},

	async resume(accountId: string, id: string) {
		const existing = await subscriptionService.getById(accountId, id);
		const wasActive = existing.status === "active";

		logger.info(
			{ subId: id, accountId, currentStatus: existing.status, wasActive },
			"[resume] called",
		);

		const [sub] = await db
			.update(subscriptions)
			.set({ status: "active" })
			.where(
				and(eq(subscriptions.id, id), eq(subscriptions.accountId, accountId)),
			)
			.returning();

		if (!wasActive) {
			logger.info(
				{ subId: id },
				"[resume] was NOT active — calling activateConnectorRules",
			);
			await activateConnectorRules(sub!);
		} else {
			logger.info(
				{ subId: id },
				"[resume] was already active — ensuring connector hooks are active",
			);
			await ensureConnectorHooks(sub!);
		}

		return sub!;
	},

	async delete(accountId: string, id: string) {
		const existing = await subscriptionService.getById(accountId, id);
		const wasActive = existing.status === "active";

		logger.info(
			{ subId: id, accountId, currentStatus: existing.status, wasActive },
			"[delete] called",
		);

		await db
			.update(subscriptions)
			.set({ status: "paused", deletedAt: new Date() })
			.where(
				and(eq(subscriptions.id, id), eq(subscriptions.accountId, accountId)),
			);

		if (wasActive) {
			logger.info(
				{ subId: id },
				"[delete] was active — calling deactivateConnectorRules",
			);
			await deactivateConnectorRules(existing);
		} else {
			logger.info(
				{ subId: id, currentStatus: existing.status },
				"[delete] was NOT active — skipping deactivateConnectorRules",
			);
		}
	},
};
