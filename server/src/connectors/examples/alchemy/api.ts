/** Alchemy Notify API wrapper for managing webhooks. */

import { env } from "../../../config/env";
import { logger } from "../../../lib/logger";

const ALCHEMY_API_BASE = "https://dashboard.alchemy.com/api";

type NftFilter = { contract_address: string; token_id?: string };

interface CreateWebhookParams {
	network: string;
	webhookType: "ADDRESS_ACTIVITY" | "NFT_ACTIVITY";
	webhookUrl: string;
	name?: string;
	addresses?: string[];
	nftFilters?: NftFilter[];
}

interface AlchemyWebhookResponse {
	data: {
		id: string;
		signing_key: string;
		network: string;
		webhook_type: string;
		webhook_url: string;
		is_active: boolean;
		addresses?: string[];
		nft_filters?: NftFilter[];
	};
}

interface AlchemyTeamWebhooksResponse {
	data: Array<{
		id: string;
		signing_key: string;
		network: string;
		webhook_type: string;
		webhook_url: string;
		is_active: boolean;
	}>;
}

async function alchemyFetch<T>(
	path: string,
	options: RequestInit = {},
): Promise<T> {
	if (!env.ALCHEMY_AUTH_TOKEN) {
		throw new Error("ALCHEMY_AUTH_TOKEN is not configured");
	}

	const url = `${ALCHEMY_API_BASE}${path}`;
	const res = await fetch(url, {
		...options,
		headers: {
			"Content-Type": "application/json",
			"X-Alchemy-Token": env.ALCHEMY_AUTH_TOKEN,
			...options.headers,
		},
	});

	if (!res.ok) {
		const body = await res.text();
		logger.error({ status: res.status, body, path }, "Alchemy API error");
		throw new Error(`Alchemy API ${res.status}: ${body}`);
	}

	return res.json() as Promise<T>;
}

export async function createWebhook(
	params: CreateWebhookParams,
): Promise<{ webhookId: string; signingKey: string }> {
	const body: Record<string, unknown> = {
		network: params.network,
		webhook_type: params.webhookType,
		webhook_url: params.webhookUrl,
		...(params.name && { name: params.name }),
	};

	if (params.webhookType === "ADDRESS_ACTIVITY" && params.addresses) {
		body.addresses = params.addresses;
	}
	if (params.webhookType === "NFT_ACTIVITY" && params.nftFilters) {
		body.nft_filters = params.nftFilters;
	}

	const result = await alchemyFetch<AlchemyWebhookResponse>("/create-webhook", {
		method: "POST",
		body: JSON.stringify(body),
	});

	logger.info(
		{
			webhookId: result.data.id,
			network: params.network,
			type: params.webhookType,
		},
		"Created Alchemy webhook",
	);

	return { webhookId: result.data.id, signingKey: result.data.signing_key };
}

export async function updateWebhookAddresses(
	webhookId: string,
	toAdd: string[],
	toRemove: string[],
): Promise<void> {
	await alchemyFetch("/update-webhook-addresses", {
		method: "PATCH",
		body: JSON.stringify({
			webhook_id: webhookId,
			addresses_to_add: toAdd,
			addresses_to_remove: toRemove,
		}),
	});

	logger.info(
		{ webhookId, added: toAdd.length, removed: toRemove.length },
		"Updated Alchemy webhook addresses",
	);
}

export async function updateWebhookNftFilters(
	webhookId: string,
	toAdd: NftFilter[],
	toRemove: NftFilter[],
): Promise<void> {
	await alchemyFetch("/update-webhook-nft-filters", {
		method: "PATCH",
		body: JSON.stringify({
			webhook_id: webhookId,
			nft_filters_to_add: toAdd,
			nft_filters_to_remove: toRemove,
		}),
	});

	logger.info(
		{ webhookId, added: toAdd.length, removed: toRemove.length },
		"Updated Alchemy webhook NFT filters",
	);
}

export async function getTeamWebhooks(): Promise<
	Array<{ id: string; signingKey: string }>
> {
	const result =
		await alchemyFetch<AlchemyTeamWebhooksResponse>("/team-webhooks");

	return result.data.map((w) => ({
		id: w.id,
		signingKey: w.signing_key,
	}));
}

export async function deleteWebhook(webhookId: string): Promise<void> {
	await alchemyFetch("/delete-webhook", {
		method: "DELETE",
		body: JSON.stringify({ webhook_id: webhookId }),
	});

	logger.info({ webhookId }, "Deleted Alchemy webhook");
}
