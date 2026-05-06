import { gt } from "drizzle-orm";
import { env } from "../config/env";
import { db } from "../db";
import { connectorRules } from "../db/schema";
import { logger } from "../lib/logger";
import { getConnectorRegistryById } from "./registry";
import type { BaseConnector, ConnectorLifecycleHooks } from "./types";

class ConnectorManager {
	private running = new Map<string, BaseConnector>();
	private hooks = new Map<string, ConnectorLifecycleHooks>();
	private registry = getConnectorRegistryById(env);

	constructor() {
		for (const connector of this.registry.values()) {
			if (connector.hooks) {
				this.hooks.set(connector.id, connector.hooks);
			}
		}
	}

	registerHooks(connectorId: string, hooks: ConnectorLifecycleHooks): void {
		this.hooks.set(connectorId, hooks);
	}

	async notifyRuleActivated(
		connectorId: string,
		filter: Record<string, unknown>,
	): Promise<void> {
		const h = this.hooks.get(connectorId);
		if (h?.onRuleActivated) {
			await h.onRuleActivated(connectorId, filter);
		}
	}

	async notifyRuleDeactivated(
		connectorId: string,
		filter: Record<string, unknown>,
	): Promise<void> {
		const h = this.hooks.get(connectorId);
		if (h?.onRuleDeactivated) {
			await h.onRuleDeactivated(connectorId, filter);
		}
	}

	async initialize(): Promise<void> {
		// Find all connector IDs that have at least one active rule
		const activeRules = await db
			.select({ connectorId: connectorRules.connectorId })
			.from(connectorRules)
			.where(gt(connectorRules.refCount, 0));

		const activeConnectorIds = new Set(activeRules.map((r) => r.connectorId));

		for (const connectorId of activeConnectorIds) {
			this.activate(connectorId);
		}

		logger.info(
			{ connectors: [...activeConnectorIds] },
			"ConnectorManager initialized",
		);
	}

	activate(connectorId: string): void {
		logger.info(
			{ connectorId, alreadyRunning: this.running.has(connectorId) },
			"[ConnectorManager.activate] called",
		);

		if (this.running.has(connectorId)) {
			logger.info(
				{ connectorId },
				"[ConnectorManager.activate] already running — skipping",
			);
			return;
		}

		const definition = this.registry.get(connectorId);
		if (!definition?.factory) {
			logger.warn(
				{ connectorId },
				"[ConnectorManager.activate] no factory for connector",
			);
			return;
		}

		const connector = definition.factory();
		this.running.set(connectorId, connector);
		connector.start();
		logger.info(
			{ connectorId, runningConnectors: [...this.running.keys()] },
			"[ConnectorManager.activate] connector started",
		);
	}

	async deactivate(connectorId: string): Promise<void> {
		logger.info(
			{ connectorId, runningConnectors: [...this.running.keys()] },
			"[ConnectorManager.deactivate] called",
		);

		// Check if any rules remain (refCount > 0) before stopping
		const remaining = await db
			.select({ connectorId: connectorRules.connectorId })
			.from(connectorRules)
			.where(gt(connectorRules.refCount, 0));

		const stillNeeded = remaining.some((r) => r.connectorId === connectorId);

		logger.info(
			{
				connectorId,
				stillNeeded,
				remainingRules: remaining.map((r) => r.connectorId),
			},
			"[ConnectorManager.deactivate] checked remaining rules",
		);

		if (stillNeeded) {
			logger.info(
				{ connectorId },
				"[ConnectorManager.deactivate] still needed by other rules — NOT stopping",
			);
			return;
		}

		const connector = this.running.get(connectorId);
		if (!connector) {
			logger.warn(
				{ connectorId },
				"[ConnectorManager.deactivate] connector not in running map — nothing to stop",
			);
			return;
		}

		connector.stop();
		this.running.delete(connectorId);
		logger.info(
			{ connectorId, runningConnectors: [...this.running.keys()] },
			"[ConnectorManager.deactivate] connector stopped",
		);
	}
}

export const connectorManager = new ConnectorManager();
