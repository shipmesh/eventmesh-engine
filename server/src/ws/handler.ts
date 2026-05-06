import { HTTPException } from "hono/http-exception";
import { authService } from "../domains/auth";
import { subscriptionService } from "../domains/subscriptions/service";
import { logger } from "../lib/logger";
import { wsRegistry } from "./registry";
import type { WSContext } from "hono/ws";

type WsSubscribeMessage = {
	op: "subscribe";
	subs: string[];
};

export async function wsHandler(
	ws: WSContext,
	apiKey: string | undefined,
): Promise<void> {
	if (!apiKey) {
		ws.close(4001, "Missing API key");
		return;
	}

	const account = await authService.getAccountByApiKey(apiKey);
	if (!account) {
		ws.close(4001, "Invalid API key");
		return;
	}

	wsRegistry.set(account.id, ws);
	logger.info({ accountId: account.id }, "WS session opened");

	// Message handling is done in the onMessage callback returned by createWsHandler
	// This function sets up the session; actual message parsing is in the returned handlers.
	// We store accountId on the ws via a closure in createWsHandler below.
}

export function createWsHandlers() {
	return {
		async onOpen(evt: Event, ws: WSContext) {
			// Auth happens via query param; we resolve in onMessage on first message
			// or rely on the upgrade handler to validate before upgrading.
			// Nothing to do here — auth is validated at upgrade time.
		},

		async onMessage(evt: MessageEvent, ws: WSContext, accountId: string) {
			let msg: WsSubscribeMessage;
			try {
				msg = JSON.parse(evt.data as string) as WsSubscribeMessage;
			} catch {
				ws.send(JSON.stringify({ op: "error", message: "Invalid JSON" }));
				return;
			}

			if (msg.op === "subscribe") {
				const subIds = msg.subs ?? [];

				// Validate all subs belong to this account
				const resumedIds: string[] = [];
				for (const subId of subIds) {
					try {
						await subscriptionService.resume(accountId, subId);
						resumedIds.push(subId);
					} catch {
						logger.warn(
							{ accountId, subId },
							"WS subscribe: sub not found or not owned",
						);
					}
				}

				ws.send(JSON.stringify({ op: "subscribed", subs: resumedIds }));
			}
		},

		onClose(evt: CloseEvent, ws: WSContext, accountId: string) {
			wsRegistry.delete(accountId);
			logger.info({ accountId }, "WS session closed");
		},
	};
}
