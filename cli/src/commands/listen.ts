import type { Command } from "commander";
import type { WsEventMessage } from "shared";
import { readConfig, resolveApiKey, resolveServerUrl } from "../config";

const MAX_RECONNECT_DELAY = 30_000;
const INITIAL_RECONNECT_DELAY = 1_000;
const PING_INTERVAL = 30_000;
const FLUSH_WINDOW = 2_500;

export function registerListen(program: Command): void {
	program
		.command("listen <ids...>")
		.description("Resume subscriptions and stream events to a local hook")
		.option(
			"--hook-url <url>",
			"Full URL to POST events to (overrides --hook-port)",
		)
		.option("--hook-port <port>", "Local HTTP port to POST events to", "18789")
		.option("--hook-secret <secret>", "Bearer token for the local hook")
		.option(
			"--hook-extra <json>",
			"Extra JSON fields to merge into hook payload",
		)
		.option(
			"--hook-message-key <key>",
			'Key name for the summary string (default: "text", use "message" for OpenClaw /hooks/agent)',
		)
		.option("--stdout", "Write events as NDJSON to stdout (bypasses hook)")
		.action(
			async (
				ids: string[],
				opts: {
					hookUrl?: string;
					hookPort: string;
					hookSecret?: string;
					hookExtra?: string;
					hookMessageKey?: string;
					stdout?: boolean;
				},
			) => {
				const config = readConfig();
				const serverUrl = resolveServerUrl(config);
				const apiKey = resolveApiKey(config);

				if (!apiKey) {
					console.error(
						"Error: not logged in. Run `npx eventmeshcc login` first.",
					);
					process.exit(1);
				}

				const wsUrl = serverUrl
					.replace(/^https:\/\//, "wss://")
					.replace(/^http:\/\//, "ws://");

				const hookUrl =
					opts.hookUrl ?? `http://127.0.0.1:${opts.hookPort}/hooks/wake`;

				let extraFields: Record<string, unknown> = {};
				if (opts.hookExtra) {
					try {
						extraFields = JSON.parse(opts.hookExtra);
					} catch {
						console.error("Error: --hook-extra must be valid JSON.");
						process.exit(1);
					}
				}

				const messageKey = opts.hookMessageKey ?? "text";

				// Aggregation buffer — 2.5s window, resets on each incoming event
				let buffer: WsEventMessage[] = [];
				let flushTimer: ReturnType<typeof setTimeout> | null = null;

				async function flush() {
					if (buffer.length === 0) return;
					const events = buffer.splice(0);
					const summary = events
						.map((e) => `[${e.subscription_id}] ${e.content}`)
						.join("\n");
					try {
						const headers: NonNullable<RequestInit["headers"]> = {
							"Content-Type": "application/json",
						};
						if (opts.hookSecret)
							headers["Authorization"] = `Bearer ${opts.hookSecret}`;
						const payload = {
							[messageKey]: summary,
							events,
							...extraFields,
						};
						await fetch(hookUrl, {
							method: "POST",
							headers,
							body: JSON.stringify(payload),
						});
					} catch (err) {
						console.error("Hook delivery failed:", err);
					}
				}

				function scheduleFlush() {
					if (flushTimer) clearTimeout(flushTimer);
					flushTimer = setTimeout(flush, FLUSH_WINDOW);
				}

				// Reconnection state
				let reconnectDelay = INITIAL_RECONNECT_DELAY;
				let stopping = false;
				let pingTimer: ReturnType<typeof setInterval> | null = null;
				let ws: WebSocket | null = null;

				function shutdown(signal: string) {
					stopping = true;
					process.stderr.write(`\n${signal} received, shutting down...\n`);
					ws?.close();
				}

				process.on("SIGINT", () => shutdown("SIGINT"));
				process.on("SIGTERM", () => shutdown("SIGTERM"));

				function connect() {
					process.stderr.write(`Connecting to ${wsUrl}...\n`);
					// Connect without credentials in the URL — auth is sent
					// as the first message once the socket is open.
					ws = new WebSocket(`${wsUrl}/ws`);

					ws.onopen = () => {
						reconnectDelay = INITIAL_RECONNECT_DELAY;
						ws?.send(JSON.stringify({ op: "auth", key: apiKey }));
						// Start keepalive pings
						if (pingTimer) clearInterval(pingTimer);
						pingTimer = setInterval(() => {
							if (ws?.readyState === WebSocket.OPEN) {
								ws.send(JSON.stringify({ op: "ping" }));
							}
						}, PING_INTERVAL);
					};

					ws.onmessage = (evt) => {
						let msg: { op: string } & Record<string, unknown>;
						try {
							msg = JSON.parse(evt.data as string);
						} catch {
							return;
						}

						if (msg.op === "ready") {
							ws?.send(JSON.stringify({ op: "subscribe", subs: ids }));
						} else if (msg.op === "subscribed") {
							const subs = (msg.subs as string[]) ?? [];
							const skipped =
								(msg.skipped as Array<{ id: string; reason: string }>) ?? [];
							if (subs.length > 0) {
								process.stderr.write(`Listening on: ${subs.join(", ")}\n`);
							}
							for (const s of skipped) {
								process.stderr.write(
									`Skipping ${s.id}: ${s.reason} (resume it via the API to receive events)\n`,
								);
							}
						} else if (msg.op === "event") {
							const event = msg as unknown as WsEventMessage;
							if (opts.stdout) {
								process.stdout.write(JSON.stringify(event) + "\n");
							} else {
								buffer.push(event);
								scheduleFlush();
								console.log(
									`[${event.subscription_id}] ${event.content.slice(0, 80)}`,
								);
							}
						} else if (msg.op === "events") {
							const batch = msg as unknown as {
								items: WsEventMessage[];
								credits_remaining: number;
							};
							for (const event of batch.items) {
								if (opts.stdout) {
									process.stdout.write(JSON.stringify(event) + "\n");
								} else {
									buffer.push(event);
									console.log(
										`[${event.subscription_id}] ${event.content.slice(0, 80)}`,
									);
								}
							}
							if (!opts.stdout) scheduleFlush();
						} else if (msg.op === "error") {
							console.error(`Server error: ${msg.message}`);
						}
						// op: "pong" — silently ignored
					};

					ws.onclose = () => {
						if (pingTimer) clearInterval(pingTimer);
						if (stopping) {
							process.exit(0);
						}
						process.stderr.write(
							`Connection lost. Reconnecting in ${Math.round(reconnectDelay / 1000)}s...\n`,
						);
						setTimeout(connect, reconnectDelay);
						reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
					};

					ws.onerror = () => {
						// onclose will fire after this — reconnect happens there
					};
				}

				connect();
			},
		);
}
