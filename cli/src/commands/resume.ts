import type { Command } from "commander";
import { ApiError, createApiClient } from "../api";
import { readConfig, resolveApiKey, resolveServerUrl } from "../config";

export function registerResume(program: Command): void {
	program
		.command("resume <id>")
		.description("Resume a paused subscription")
		.action(async (id: string) => {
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
				await client.resumeSubscription(id);
				console.log(`Subscription ${id} resumed.`);
			} catch (err) {
				if (err instanceof ApiError) {
					console.error(`Error: ${err.message}`);
					process.exit(1);
				}
				throw err;
			}
		});
}
