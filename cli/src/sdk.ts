import type { WsEventMessage } from "shared";

type EventHandler = (event: WsEventMessage) => void;

export class Eventmesh {
	private handlers: Map<string, EventHandler[]> = new Map();
	private ws: WebSocket | null = null;

	constructor(private opts: { apiKey: string; serverUrl?: string }) {}

	on(subscriptionId: string, handler: EventHandler): this {
		const list = this.handlers.get(subscriptionId) ?? [];
		this.handlers.set(subscriptionId, [...list, handler]);
		if (!this.ws) this._connect();
		else this._subscribe([subscriptionId]);
		return this;
	}

	disconnect() {
		this.ws?.close();
		this.ws = null;
	}

	private _connect() {
		const base = this.opts.serverUrl ?? "http://localhost:3000";
		const wsUrl = base.replace(/^https/, "wss").replace(/^http/, "ws");
		// Connect without credentials in the URL — auth is sent as the first
		// message once the socket is open. This keeps the API key out of
		// server/proxy access logs, browser history, and Referer headers.
		this.ws = new WebSocket(`${wsUrl}/ws`);
		this.ws.onopen = () => {
			this.ws?.send(JSON.stringify({ op: "auth", key: this.opts.apiKey }));
		};
		this.ws.onmessage = (evt) => {
			try {
				const msg = JSON.parse(evt.data as string);
				if (msg.op === "ready") {
					this._subscribe([...this.handlers.keys()]);
				} else if (msg.op === "event") {
					for (const h of this.handlers.get(msg.subscription_id) ?? []) h(msg);
				} else if (msg.op === "events") {
					for (const item of msg.items) {
						for (const h of this.handlers.get(item.subscription_id) ?? [])
							h(item);
					}
				}
			} catch {}
		};
	}

	private _subscribe(ids: string[]) {
		if (this.ws?.readyState === WebSocket.OPEN)
			this.ws.send(JSON.stringify({ op: "subscribe", subs: ids }));
	}
}
