import type { Command } from "commander";
import { ApiError, createApiClient } from "../api";
import { readConfig, resolveApiKey, resolveServerUrl } from "../config";
import { printTable } from "../format";

export function registerConnectors(program: Command): void {
	program
		.command("connectors")
		.description("List available connectors")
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
				const connectors = await client.listConnectors();
				console.log(`\nConnectors (${connectors.length})`);
				printTable(
					connectors.map((c) => [
						c.name,
						c.type,
						`[${c.capabilities.join(", ")}]`,
						c.status,
					]),
					[
						{ header: "Name", width: 14 },
						{ header: "Type", width: 12 },
						{ header: "Capabilities", width: 38 },
						{ header: "Status", width: 8 },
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
