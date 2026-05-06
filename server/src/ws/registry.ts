import type { WSContext } from "hono/ws";

class WsRegistry {
	private sessions = new Map<string, WSContext>();

	set(accountId: string, ws: WSContext): void {
		this.sessions.set(accountId, ws);
	}

	get(accountId: string): WSContext | undefined {
		return this.sessions.get(accountId);
	}

	delete(accountId: string): void {
		this.sessions.delete(accountId);
	}
}

export const wsRegistry = new WsRegistry();
