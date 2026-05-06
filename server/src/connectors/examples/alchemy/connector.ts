/** Alchemy webhook connector — lifecycle managed via hooks, not start/stop. */

import { eq, and, sql } from "drizzle-orm";
import { db } from "../../../db";
import { webhookRegistrations } from "../../../db/schema";
import { env } from "../../../config/env";
import { logger } from "../../../lib/logger";
import { isBlacklisted, validateNetwork } from "./registry";
import {
	createWebhook,
	updateWebhookAddresses,
	updateWebhookNftFilters,
	deleteWebhook,
	getTeamWebhooks,
} from "./api";
import { storeSigningKey, deleteSigningKey } from "./signing-keys";
import type { BaseConnector, ConnectorLifecycleHooks } from "../../types";

export class AlchemyConnector implements BaseConnector {
	start(): void {
		logger.info("AlchemyConnector: no-op start (webhook-based)");
	}
	stop(): void {
		logger.info("AlchemyConnector: no-op stop (webhook-based)");
	}
}

function getWebhookUrl(): string {
	if (!env.PUBLIC_URL) {
		throw new Error("PUBLIC_URL is required for Alchemy webhook registration");
	}
	return `${env.PUBLIC_URL}/api/webhooks/alchemy`;
}

export const alchemyLifecycleHooks: ConnectorLifecycleHooks = {
	async onRuleActivated(_connectorId: string, filter: Record<string, unknown>) {
		const network = filter.network as string;
		const webhookType = filter.webhook_type as string;

		if (!validateNetwork(network)) {
			throw new Error(`Unsupported Alchemy network: ${network}`);
		}

		if (webhookType === "ADDRESS_ACTIVITY") {
			const addresses = (filter._addresses as string[]) ?? [];
			for (const addr of addresses) {
				if (isBlacklisted(addr, network)) {
					throw new Error(
						`Address ${addr} is blacklisted (high-volume contract)`,
					);
				}
			}
			await upsertAddressWebhook(webhookType, network, addresses);
		} else if (webhookType === "NFT_ACTIVITY") {
			const nftFilters =
				(filter._nft_filters as Array<{
					contract_address: string;
					token_id?: string;
				}>) ?? [];
			for (const f of nftFilters) {
				if (isBlacklisted(f.contract_address, network)) {
					throw new Error(`Contract ${f.contract_address} is blacklisted`);
				}
			}
			await upsertNftWebhook(webhookType, network, nftFilters);
		}
	},

	async onRuleDeactivated(
		_connectorId: string,
		filter: Record<string, unknown>,
	) {
		const network = filter.network as string;
		const webhookType = filter.webhook_type as string;

		if (webhookType === "ADDRESS_ACTIVITY") {
			const addresses = (filter._addresses as string[]) ?? [];
			await removeAddresses(webhookType, network, addresses);
		} else if (webhookType === "NFT_ACTIVITY") {
			const nftFilters =
				(filter._nft_filters as Array<{
					contract_address: string;
					token_id?: string;
				}>) ?? [];
			await removeNftFilters(webhookType, network, nftFilters);
		}
	},
};

async function upsertAddressWebhook(
	webhookType: string,
	network: string,
	newAddresses: string[],
): Promise<void> {
	const [existing] = await db
		.select()
		.from(webhookRegistrations)
		.where(
			and(
				eq(webhookRegistrations.webhookType, webhookType),
				eq(webhookRegistrations.network, network),
			),
		);

	if (existing) {
		const currentAddresses = (existing.addresses ?? []) as string[];
		const toAdd = newAddresses.filter((a) => !currentAddresses.includes(a));
		if (toAdd.length === 0) return;

		await updateWebhookAddresses(existing.alchemyWebhookId, toAdd, []);
		await db
			.update(webhookRegistrations)
			.set({
				addresses: [...currentAddresses, ...toAdd],
				updatedAt: new Date(),
			})
			.where(eq(webhookRegistrations.id, existing.id));

		logger.info(
			{ network, webhookType, added: toAdd },
			"Added addresses to existing Alchemy webhook",
		);
	} else {
		const { webhookId, signingKey } = await createWebhook({
			network,
			webhookType: webhookType as "ADDRESS_ACTIVITY",
			webhookUrl: getWebhookUrl(),
			name: `eventmesh-${network}-${webhookType}`,
			addresses: newAddresses,
		});

		await storeSigningKey(webhookId, signingKey);

		await db.insert(webhookRegistrations).values({
			alchemyWebhookId: webhookId,
			webhookType,
			network,
			addresses: newAddresses,
			nftFilters: [],
		});

		logger.info(
			{ network, webhookType, webhookId, addresses: newAddresses },
			"Created new Alchemy webhook",
		);
	}
}

async function upsertNftWebhook(
	webhookType: string,
	network: string,
	newFilters: Array<{ contract_address: string; token_id?: string }>,
): Promise<void> {
	const [existing] = await db
		.select()
		.from(webhookRegistrations)
		.where(
			and(
				eq(webhookRegistrations.webhookType, webhookType),
				eq(webhookRegistrations.network, network),
			),
		);

	if (existing) {
		const currentFilters = (existing.nftFilters ?? []) as Array<{
			contract_address: string;
			token_id?: string;
		}>;
		const toAdd = newFilters.filter(
			(nf) =>
				!currentFilters.some(
					(cf) =>
						cf.contract_address === nf.contract_address &&
						cf.token_id === nf.token_id,
				),
		);
		if (toAdd.length === 0) return;

		await updateWebhookNftFilters(existing.alchemyWebhookId, toAdd, []);
		await db
			.update(webhookRegistrations)
			.set({
				nftFilters: [...currentFilters, ...toAdd],
				updatedAt: new Date(),
			})
			.where(eq(webhookRegistrations.id, existing.id));
	} else {
		const { webhookId, signingKey } = await createWebhook({
			network,
			webhookType: webhookType as "NFT_ACTIVITY",
			webhookUrl: getWebhookUrl(),
			name: `eventmesh-${network}-${webhookType}`,
			nftFilters: newFilters,
		});

		await storeSigningKey(webhookId, signingKey);

		await db.insert(webhookRegistrations).values({
			alchemyWebhookId: webhookId,
			webhookType,
			network,
			addresses: [],
			nftFilters: newFilters,
		});
	}
}

async function removeAddresses(
	webhookType: string,
	network: string,
	addressesToRemove: string[],
): Promise<void> {
	const [existing] = await db
		.select()
		.from(webhookRegistrations)
		.where(
			and(
				eq(webhookRegistrations.webhookType, webhookType),
				eq(webhookRegistrations.network, network),
			),
		);

	if (!existing) return;

	const currentAddresses = (existing.addresses ?? []) as string[];
	const remaining = currentAddresses.filter(
		(a) => !addressesToRemove.includes(a),
	);

	if (remaining.length === 0) {
		await deleteWebhook(existing.alchemyWebhookId);
		await deleteSigningKey(existing.alchemyWebhookId);
		await db
			.delete(webhookRegistrations)
			.where(eq(webhookRegistrations.id, existing.id));
		logger.info({ network, webhookType }, "Deleted empty Alchemy webhook");
	} else {
		await updateWebhookAddresses(
			existing.alchemyWebhookId,
			[],
			addressesToRemove,
		);
		await db
			.update(webhookRegistrations)
			.set({ addresses: remaining, updatedAt: new Date() })
			.where(eq(webhookRegistrations.id, existing.id));
	}
}

async function removeNftFilters(
	webhookType: string,
	network: string,
	filtersToRemove: Array<{ contract_address: string; token_id?: string }>,
): Promise<void> {
	const [existing] = await db
		.select()
		.from(webhookRegistrations)
		.where(
			and(
				eq(webhookRegistrations.webhookType, webhookType),
				eq(webhookRegistrations.network, network),
			),
		);

	if (!existing) return;

	const currentFilters = (existing.nftFilters ?? []) as Array<{
		contract_address: string;
		token_id?: string;
	}>;
	const remaining = currentFilters.filter(
		(cf) =>
			!filtersToRemove.some(
				(rf) =>
					rf.contract_address === cf.contract_address &&
					rf.token_id === cf.token_id,
			),
	);

	if (remaining.length === 0) {
		await deleteWebhook(existing.alchemyWebhookId);
		await deleteSigningKey(existing.alchemyWebhookId);
		await db
			.delete(webhookRegistrations)
			.where(eq(webhookRegistrations.id, existing.id));
		logger.info({ network, webhookType }, "Deleted empty Alchemy NFT webhook");
	} else {
		await updateWebhookNftFilters(
			existing.alchemyWebhookId,
			[],
			filtersToRemove,
		);
		await db
			.update(webhookRegistrations)
			.set({ nftFilters: remaining, updatedAt: new Date() })
			.where(eq(webhookRegistrations.id, existing.id));
	}
}

export async function syncAlchemySigningKeys(): Promise<void> {
	try {
		const webhooks = await getTeamWebhooks();
		for (const w of webhooks) {
			await storeSigningKey(w.id, w.signingKey);
		}
		logger.info(
			{ count: webhooks.length },
			"Synced Alchemy webhook signing keys to Redis",
		);
	} catch (err) {
		logger.error({ err }, "Failed to sync Alchemy signing keys");
	}
}
