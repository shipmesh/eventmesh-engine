import type { TokenMeta } from "./types";

/** Metadata for a token pair subscription, used by the parser at event time */
export interface TokenPairMeta {
	baseToken: TokenMeta;
	quoteToken: TokenMeta;
}

/**
 * Derives a stable key for a vault-based subscription.
 * Sorts vault addresses to ensure consistent keys regardless of insertion order.
 */
export function deriveSubscriptionKey(vaultAddresses: string[]): string {
	return [...vaultAddresses].sort().join(",");
}

/**
 * In-memory registry that tracks:
 * - Token pair metadata (resolved during normalizeFilter, persisted across reconnects)
 * - Helius subscription IDs (ephemeral — tied to WS connection lifetime)
 * - Vault addresses per subscription (for re-subscribing on reconnect)
 */
class SubscriptionRegistry {
	/** Subscription key -> resolved token pair metadata */
	private pairMeta = new Map<string, TokenPairMeta>();

	/** Subscription key -> Helius subscription ID */
	private heliusSubscriptions = new Map<string, number>();

	/** Helius subscription ID -> subscription key (reverse lookup for incoming messages) */
	private reverseSubscriptions = new Map<number, string>();

	/** Subscription key -> vault addresses (for re-subscribing on reconnect) */
	private vaultAddresses = new Map<string, string[]>();

	// --- Token pair metadata ---

	setPairMeta(key: string, meta: TokenPairMeta): void {
		this.pairMeta.set(key, meta);
	}

	getPairMeta(key: string): TokenPairMeta | undefined {
		return this.pairMeta.get(key);
	}

	removePairMeta(key: string): void {
		this.pairMeta.delete(key);
	}

	// --- Vault addresses ---

	setVaultAddresses(key: string, vaults: string[]): void {
		this.vaultAddresses.set(key, vaults);
	}

	getVaultAddresses(key: string): string[] | undefined {
		return this.vaultAddresses.get(key);
	}

	removeVaultAddresses(key: string): void {
		this.vaultAddresses.delete(key);
	}

	// --- Helius subscription mapping ---

	setSubscription(key: string, subId: number): void {
		this.heliusSubscriptions.set(key, subId);
		this.reverseSubscriptions.set(subId, key);
	}

	getSubscription(key: string): number | undefined {
		return this.heliusSubscriptions.get(key);
	}

	removeSubscription(key: string): void {
		const subId = this.heliusSubscriptions.get(key);
		if (subId !== undefined) {
			this.reverseSubscriptions.delete(subId);
		}
		this.heliusSubscriptions.delete(key);
	}

	getKeyBySubscriptionId(subId: number): string | undefined {
		return this.reverseSubscriptions.get(subId);
	}

	/** All subscription keys that have metadata (for re-subscribing on reconnect) */
	getAllKeys(): string[] {
		return [...this.pairMeta.keys()];
	}

	/** Clear subscription state only (called on WS close — pair metadata & vaults survive) */
	clearSubscriptions(): void {
		this.heliusSubscriptions.clear();
		this.reverseSubscriptions.clear();
	}

	/** Reset all state */
	clear(): void {
		this.pairMeta.clear();
		this.heliusSubscriptions.clear();
		this.reverseSubscriptions.clear();
		this.vaultAddresses.clear();
	}
}

export const subscriptionRegistry = new SubscriptionRegistry();
