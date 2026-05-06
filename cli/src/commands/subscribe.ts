import type { Command } from "commander";
import { ApiError, createApiClient } from "../api";
import { readConfig, resolveApiKey, resolveServerUrl } from "../config";
import { printSubscription } from "../format";

export function registerSubscribe(program: Command): void {
	program
		.command("subscribe <intent>")
		.description("Create a new subscription")
		.option("--limit <n>", "Maximum number of deliveries", parseInt)
		.option(
			"--sensitivity <val>",
			"Match sensitivity (broad|balanced|precise or 0-1)",
		)
		.option("--webhook <url>", "Webhook delivery URL")
		.option("--active", "Start the subscription active immediately")
		.action(
			async (
				intent: string,
				opts: {
					limit?: number;
					sensitivity?: string;
					webhook?: string;
					active?: boolean;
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

				const client = createApiClient({ serverUrl, apiKey });

				const sensitivity: string | number | undefined =
					opts.sensitivity !== undefined
						? Number.isNaN(Number(opts.sensitivity))
							? opts.sensitivity
							: Number.parseFloat(opts.sensitivity)
						: undefined;

				try {
					const sub = await client.createSubscription({
						intent,
						...(opts.limit !== undefined ? { limit: opts.limit } : {}),
						...(sensitivity !== undefined ? { sensitivity } : {}),
						...(opts.webhook ? { webhook: opts.webhook } : {}),
						...(opts.active ? { isActive: true } : {}),
					});
					printSubscription(sub);
				} catch (err) {
					if (err instanceof ApiError) {
						console.error(`Error: ${err.message}`);
						process.exit(1);
					}
					throw err;
				}
			},
		);
}
