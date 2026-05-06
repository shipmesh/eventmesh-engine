import { enqueueEvent } from "../../../queue/event-queue";
import { logger } from "../../../lib/logger";
import { env } from "../../../config/env";
import type { BaseConnector, ConnectorLifecycleHooks } from "../../types";
import type { SolDefiEnrichedFilter } from "./types";
import {
	subscriptionRegistry,
	deriveSubscriptionKey,
	type TokenPairMeta,
} from "./pool-registry";
import { parseTransaction, type HeliusTransaction } from "./parser";

const PING_INTERVAL_MS = 30_000;
const INITIAL_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;

/**
 * Helius Enhanced WS may nest the transaction payload in different ways.
 * Try multiple known shapes and return the unwrapped HeliusTransaction,
 * or null if the payload doesn't match any known shape.
 */
// biome-ignore lint/suspicious/noExplicitAny: Helius payload shape varies
function unwrapHeliusPayload(raw: any): HeliusTransaction | null {
	if (!raw) return null;

	// Shape 1: flat — { signature, transaction, meta } (what our type expects)
	if (raw.signature && raw.meta) {
		return raw as HeliusTransaction;
	}

	// Shape 2: nested in .transaction — { transaction: { signature, transaction, meta } }
	if (raw.transaction?.signature && raw.transaction?.meta) {
		return raw.transaction as HeliusTransaction;
	}

	// Shape 3: nested in .transaction.transaction — { transaction: { transaction: { ... }, meta: { ... } } }
	if (raw.transaction?.transaction && raw.transaction?.meta) {
		return {
			signature: raw.transaction.signature ?? raw.signature ?? "unknown",
			transaction: raw.transaction.transaction,
			meta: raw.transaction.meta,
		} as HeliusTransaction;
	}

	// Unknown shape — log the top-level keys for debugging
	logger.warn(
		{
			topKeys: Object.keys(raw),
			hasTransaction: !!raw.transaction,
			transactionKeys: raw.transaction ? Object.keys(raw.transaction) : null,
		},
		"SolDefiConnector: unknown Helius payload shape",
	);
	return null;
}

function getWsUrl(): string {
	return `wss://atlas-mainnet.helius-rpc.com/?api-key=${env.HELIUS_API_KEY}`;
}

/** JSON-RPC request ID counter */
let rpcIdCounter = 1;

/**
 * Tracks pending transactionSubscribe requests so we can map the RPC response
 * back to a subscription key and store the Helius subscription ID.
 */
const pendingSubscriptions = new Map<
	number,
	{ subKey: string; resolve: (subId: number) => void }
>();

class SolDefiConnector implements BaseConnector {
	private ws: WebSocket | null = null;
	private pingTimer: ReturnType<typeof setInterval> | null = null;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private backoff = INITIAL_BACKOFF_MS;
	private stopped = false;

	start(): void {
		this.stopped = false;

		if (!env.HELIUS_API_KEY) {
			logger.warn(
				"SolDefiConnector: HELIUS_API_KEY not set, connector will not connect",
			);
			return;
		}

		this.connect();
	}

	stop(): void {
		this.stopped = true;
		this.clearTimers();
		if (this.ws) {
			this.ws.close();
			this.ws = null;
		}
		// Clear subscription mappings (ephemeral — tied to WS connection)
		// Pair metadata & vault addresses survive — managed by lifecycle hooks
		subscriptionRegistry.clearSubscriptions();
	}

	private connect(): void {
		if (this.stopped) return;

		logger.info("SolDefiConnector: connecting to Helius WebSocket...");
		const ws = new WebSocket(getWsUrl());
		this.ws = ws;

		ws.addEventListener("open", () => {
			logger.info("SolDefiConnector: connected");
			this.backoff = INITIAL_BACKOFF_MS;

			// Start keep-alive ping
			this.pingTimer = setInterval(() => {
				if (ws.readyState === WebSocket.OPEN) {
					ws.send(JSON.stringify({ jsonrpc: "2.0", id: 0, method: "ping" }));
				}
			}, PING_INTERVAL_MS);

			// Re-subscribe all active subscriptions (on reconnect, vault addresses are still in registry)
			this.resubscribeAll();
		});

		ws.addEventListener("message", (event) => {
			this.handleMessage(event.data as string);
		});

		ws.addEventListener("close", () => {
			logger.warn("SolDefiConnector: connection closed");
			this.clearTimers();
			subscriptionRegistry.clearSubscriptions();
			this.scheduleReconnect();
		});

		ws.addEventListener("error", (err) => {
			logger.error({ err }, "SolDefiConnector: WebSocket error");
			this.clearTimers();
			subscriptionRegistry.clearSubscriptions();
			this.scheduleReconnect();
		});
	}

	private scheduleReconnect(): void {
		if (this.stopped) return;
		const delay = this.backoff;
		this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS);
		logger.info(`SolDefiConnector: reconnecting in ${delay}ms`);
		this.reconnectTimer = setTimeout(() => this.connect(), delay);
	}

	private clearTimers(): void {
		if (this.pingTimer) {
			clearInterval(this.pingTimer);
			this.pingTimer = null;
		}
		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
	}

	private handleMessage(raw: string): void {
		let msg: Record<string, unknown>;
		try {
			msg = JSON.parse(raw);
		} catch {
			return;
		}

		// Handle RPC response (for transactionSubscribe / transactionUnsubscribe)
		if (msg.id !== undefined && msg.id !== 0) {
			const requestId = msg.id as number;
			const pending = pendingSubscriptions.get(requestId);
			if (pending && msg.result !== undefined) {
				const subId = msg.result as number;
				subscriptionRegistry.setSubscription(pending.subKey, subId);
				pending.resolve(subId);
				pendingSubscriptions.delete(requestId);
				logger.info(
					{ subKey: pending.subKey, subscriptionId: subId },
					"SolDefiConnector: subscribed to vault addresses",
				);
			}
			return;
		}

		// Handle notification (transaction data)
		const params = msg.params as
			| { subscription: number; result: unknown }
			| undefined;
		if (!params?.subscription) return;

		const subKey = subscriptionRegistry.getKeyBySubscriptionId(
			params.subscription,
		);
		if (!subKey) {
			logger.debug(
				{ subscriptionId: params.subscription },
				"SolDefiConnector: unknown subscription ID, ignoring",
			);
			return;
		}

		const pairMeta = subscriptionRegistry.getPairMeta(subKey);
		if (!pairMeta) {
			logger.warn({ subKey }, "SolDefiConnector: no pair metadata, ignoring");
			return;
		}

		// biome-ignore lint/suspicious/noExplicitAny: Helius transaction payload is complex and untyped
		const rawResult = params.result as any;

		// Helius Enhanced WS wraps the transaction data — unwrap to get our expected shape
		const txData = unwrapHeliusPayload(rawResult);
		if (!txData) {
			logger.debug(
				{ keys: rawResult ? Object.keys(rawResult) : "null" },
				"SolDefiConnector: could not unwrap transaction payload",
			);
			return;
		}

		const event = parseTransaction(txData, pairMeta);
		if (event) {
			enqueueEvent(event).catch((err) => {
				logger.error(
					{ err, eventId: event.id },
					"Failed to enqueue sol-defi event",
				);
			});
		}
	}

	/**
	 * Subscribe to pool vault addresses on the current WS connection.
	 *
	 * Uses accountInclude with vault token account addresses (OR logic).
	 * Vault accounts ARE in accountKeys for every swap transaction,
	 * so Helius reliably matches them — unlike mint addresses which are not.
	 */
	subscribeToVaults(subKey: string, vaultAddresses: string[]): void {
		if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
			logger.debug(
				{ subKey },
				"SolDefiConnector: WS not open, will subscribe on reconnect",
			);
			return;
		}

		const id = rpcIdCounter++;
		const request = {
			jsonrpc: "2.0",
			id,
			method: "transactionSubscribe",
			params: [
				{
					accountInclude: vaultAddresses,
					vote: false,
					failed: false,
				},
				{
					commitment: "confirmed",
					encoding: "jsonParsed",
					transactionDetails: "accounts",
					showRewards: false,
					maxSupportedTransactionVersion: 0,
				},
			],
		};

		const promise = new Promise<number>((resolve) => {
			pendingSubscriptions.set(id, { subKey, resolve });
		});

		this.ws.send(JSON.stringify(request));
		logger.info(
			{
				subKey,
				requestId: id,
				vaultCount: vaultAddresses.length,
				vaults: vaultAddresses,
			},
			"SolDefiConnector: sent transactionSubscribe for vault addresses",
		);

		// Timeout pending subscription after 10s
		setTimeout(() => {
			if (pendingSubscriptions.has(id)) {
				pendingSubscriptions.delete(id);
				logger.warn(
					{ subKey, requestId: id },
					"SolDefiConnector: subscription request timed out",
				);
			}
		}, 10_000);

		// We don't await here — subscription ID will be stored asynchronously
		promise.catch(() => {});
	}

	/** Unsubscribe from vault addresses on the current WS connection */
	unsubscribeFromVaults(subKey: string): void {
		const subId = subscriptionRegistry.getSubscription(subKey);
		if (subId === undefined) {
			logger.debug(
				{ subKey },
				"SolDefiConnector: no active subscription to unsubscribe",
			);
			subscriptionRegistry.removeSubscription(subKey);
			return;
		}

		if (this.ws && this.ws.readyState === WebSocket.OPEN) {
			const id = rpcIdCounter++;
			const request = {
				jsonrpc: "2.0",
				id,
				method: "transactionUnsubscribe",
				params: [subId],
			};
			this.ws.send(JSON.stringify(request));
			logger.info(
				{ subKey, subscriptionId: subId },
				"SolDefiConnector: sent transactionUnsubscribe",
			);
		}

		subscriptionRegistry.removeSubscription(subKey);
	}

	/** Re-subscribe all subscriptions that have vault addresses in the registry */
	private resubscribeAll(): void {
		const keys = subscriptionRegistry.getAllKeys();
		for (const key of keys) {
			const vaults = subscriptionRegistry.getVaultAddresses(key);
			if (vaults) {
				this.subscribeToVaults(key, vaults);
			}
		}
	}
}

// Module-level singleton so connector and lifecycle hooks share the same instance
export const solDefiConnector = new SolDefiConnector();

export const solDefiLifecycleHooks: ConnectorLifecycleHooks = {
	async onRuleActivated(
		_connectorId: string,
		filter: Record<string, unknown>,
	): Promise<void> {
		const enriched = filter as unknown as SolDefiEnrichedFilter;
		const { _baseTokenMeta, _quoteTokenMeta, _pools } = enriched;

		if (!_baseTokenMeta || !_quoteTokenMeta) {
			logger.warn("SolDefi lifecycle: no token metadata in filter");
			return;
		}

		if (!_pools || _pools.length === 0) {
			logger.warn("SolDefi lifecycle: no pools in enriched filter");
			return;
		}

		// Collect all vault addresses from discovered pools
		const vaultAddresses = _pools.flatMap((p) => [p.baseVault, p.quoteVault]);
		const subKey = deriveSubscriptionKey(vaultAddresses);

		// Store pair metadata (survives reconnects)
		const pairMeta: TokenPairMeta = {
			baseToken: _baseTokenMeta,
			quoteToken: _quoteTokenMeta,
		};
		subscriptionRegistry.setPairMeta(subKey, pairMeta);
		subscriptionRegistry.setVaultAddresses(subKey, vaultAddresses);

		// Subscribe on the WS if not already subscribed
		if (subscriptionRegistry.getSubscription(subKey) === undefined) {
			solDefiConnector.subscribeToVaults(subKey, vaultAddresses);
		}
	},

	async onRuleDeactivated(
		_connectorId: string,
		filter: Record<string, unknown>,
	): Promise<void> {
		const enriched = filter as unknown as SolDefiEnrichedFilter;
		const { _pools } = enriched;

		if (!_pools || _pools.length === 0) return;

		const vaultAddresses = _pools.flatMap((p) => [p.baseVault, p.quoteVault]);
		const subKey = deriveSubscriptionKey(vaultAddresses);

		solDefiConnector.unsubscribeFromVaults(subKey);
		subscriptionRegistry.removePairMeta(subKey);
		subscriptionRegistry.removeVaultAddresses(subKey);
	},
};

export { SolDefiConnector };
