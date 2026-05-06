import type { Command } from "commander";
import { ApiError, createApiClient } from "../api";
import { readConfig, resolveApiKey, resolveServerUrl } from "../config";
import { printSubscription } from "../format";

export function registerInspect(program: Command): void {
	program
		.command("inspect <id>")
		.description("Show full subscription details")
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
				const [sub, connectors] = await Promise.all([
					client.getSubscription(id),
					client.listConnectors(),
				]);

				const connectorMap: Record<string, string> = {};
				for (const c of connectors) {
					connectorMap[c.id] = c.name;
				}

				printSubscription(sub, connectorMap);
			} catch (err) {
				if (err instanceof ApiError) {
					console.error(`Error: ${err.message}`);
					process.exit(1);
				}
				throw err;
			}
		});
}
