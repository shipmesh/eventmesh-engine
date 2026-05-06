import type { Command } from "commander";
import { ApiError, createApiClient } from "../api";
import { readConfig, resolveApiKey, resolveServerUrl } from "../config";
import { label } from "../format";

export function registerAccount(program: Command): void {
	program
		.command("account")
		.description("Show account stats")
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
				const stats = await client.getAccount();
				console.log(`\nAccount\n`);
				console.log(label("Deliveries", stats.totalDeliveries));
				console.log(label("Active subs", stats.activeSubs));
				console.log(label("Member since", stats.createdAt));
				console.log();
			} catch (err) {
				if (err instanceof ApiError) {
					console.error(`Error: ${err.message}`);
					process.exit(1);
				}
				throw err;
			}
		});
}
