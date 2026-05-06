/** Redis-backed store for per-webhook Alchemy signing keys. */

import { getRedisConnection } from "../../../queue/connection";

const KEY_PREFIX = "alchemy:signing-key:";

export async function storeSigningKey(
	webhookId: string,
	key: string,
): Promise<void> {
	const redis = getRedisConnection();
	await redis.set(`${KEY_PREFIX}${webhookId}`, key);
}

export async function getSigningKey(webhookId: string): Promise<string | null> {
	const redis = getRedisConnection();
	return redis.get(`${KEY_PREFIX}${webhookId}`);
}

export async function deleteSigningKey(webhookId: string): Promise<void> {
	const redis = getRedisConnection();
	await redis.del(`${KEY_PREFIX}${webhookId}`);
}
