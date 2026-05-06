import { createBunWebSocket } from "hono/bun";
import { authService } from "../domains/auth";
import { subscriptionService } from "../domains/subscriptions/service";
import { logger } from "../lib/logger";
import { wsRegistry } from "./registry";

const { upgradeWebSocket, websocket } = createBunWebSocket();

export { websocket };

// Window for the client to send the `auth` message after the socket opens.
// If nothing arrives by then, we close the connection.
const AUTH_TIMEOUT_MS = 10_000;

export const wsUpgradeHandler = upgradeWebSocket(() => {
	// Resolved after a successful `auth` message
	let resolvedAccountId: string | null = null;
	let authTimer: ReturnType<typeof setTimeout> | null = null;

	return {
		onOpen(_evt, ws) {
			// API keys must NOT travel in the URL (query strings leak into
			// server/proxy/CDN access logs, browser history, Referer headers,
			// etc.). We authenticate via the first WS message instead.
			authTimer = setTimeout(() => {
				if (!resolvedAccountId) {
					ws.close(4001, "Auth timeout");
				}
			}, AUTH_TIMEOUT_MS);
		},

		async onMessage(evt, ws) {
			let msg: { op: string; key?: string; subs?: string[] };
			try {
				msg = JSON.parse(evt.data as string);
			} catch {
				ws.send(JSON.stringify({ op: "error", message: "Invalid JSON" }));
				return;
			}

			if (!resolvedAccountId) {
				if (msg.op !== "auth" || typeof msg.key !== "string") {
					ws.close(4001, "Auth required");
					return;
				}

				const account = await authService.getAccountByApiKey(msg.key);
				if (!account) {
					ws.close(4001, "Invalid API key");
					return;
				}

				resolvedAccountId = account.id;
				if (authTimer) {
					clearTimeout(authTimer);
					authTimer = null;
				}
				wsRegistry.set(account.id, ws);
				logger.info({ accountId: account.id }, "WS session opened");
				ws.send(JSON.stringify({ op: "ready" }));
				return;
			}

			if (msg.op === "ping") {
				ws.send(JSON.stringify({ op: "pong" }));
			} else if (msg.op === "subscribe") {
				// Attach this WS session to the listed subscriptions. Paused and
				// expired subscriptions stay unchanged until resumed explicitly.
				const subIds = msg.subs ?? [];
				const attached: string[] = [];
				const skipped: Array<{ id: string; reason: string }> = [];

				for (const subId of subIds) {
					try {
						const sub = await subscriptionService.getById(
							resolvedAccountId,
							subId,
						);
						if (sub.status === "active") {
							attached.push(subId);
						} else {
							skipped.push({ id: subId, reason: sub.status });
						}
					} catch (err) {
						logger.warn(
							{ accountId: resolvedAccountId, subId, err },
							"WS subscribe: sub not found or not owned",
						);
						skipped.push({ id: subId, reason: "not_found" });
					}
				}

				ws.send(JSON.stringify({ op: "subscribed", subs: attached, skipped }));
			}
		},

		onClose() {
			if (authTimer) {
				clearTimeout(authTimer);
				authTimer = null;
			}
			if (resolvedAccountId) {
				wsRegistry.delete(resolvedAccountId);
				logger.info({ accountId: resolvedAccountId }, "WS session closed");
			}
		},
	};
});
