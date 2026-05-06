import type { Command } from "commander";
import { ApiError, createApiClient } from "../api";
import { readConfig, resolveApiKey, resolveServerUrl } from "../config";
import { printTable } from "../format";

export function registerList(program: Command): void {
	program
		.command("list")
		.description("List all subscriptions")
		.action(async () => {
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

			try {
				const subs = await client.listSubscriptions();
				console.log(`\nSubscriptions (${subs.length})`);
				printTable(
					subs.map((s) => [
						s.id,
						s.status,
						s.deliveryMethod,
						s.rawIntent.length > 40
							? s.rawIntent.substring(0, 40) + "…"
							: s.rawIntent,
					]),
					[
						{ header: "ID", width: 38 },
						{ header: "Status", width: 10 },
						{ header: "Method", width: 12 },
						{ header: "Intent", width: 42 },
					],
				);
			} catch (err) {
				if (err instanceof ApiError) {
					console.error(`Error: ${err.message}`);
					process.exit(1);
				}
				throw err;
			}
		});
}
