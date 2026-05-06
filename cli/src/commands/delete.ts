import type { Command } from "commander";
import { ApiError, createApiClient } from "../api";
import { readConfig, resolveApiKey, resolveServerUrl } from "../config";
import { confirm } from "../format";

export function registerDelete(program: Command): void {
	program
		.command("delete <id>")
		.description("Delete a subscription")
		.option("--force", "Skip confirmation prompt (for non-interactive use)")
		.action(async (id: string, opts: { force?: boolean }) => {
			const config = readConfig();
			const serverUrl = resolveServerUrl(config);
			const apiKey = resolveApiKey(config);

			if (!apiKey) {
				console.error(
					"Error: not logged in. Run `npx eventmeshcc login` first.",
				);
				process.exit(1);
			}

			if (!opts.force && !confirm(`Delete subscription ${id}?`)) {
				console.log("Aborted.");
				return;
			}

			const client = createApiClient({ serverUrl, apiKey });

			try {
				await client.deleteSubscription(id);
				console.log(`Subscription ${id} deleted.`);
			} catch (err) {
				if (err instanceof ApiError) {
					console.error(`Error: ${err.message}`);
					process.exit(1);
				}
				throw err;
			}
		});
}
