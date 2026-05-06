import type { Command } from "commander";
import { ApiError, createApiClient } from "../api";
import { readConfig, resolveServerUrl, saveConfig } from "../config";
import { getFingerprint } from "../fingerprint";

export function registerLogin(program: Command): void {
	program
		.command("login [email]")
		.description("Create or retrieve an account and save the API key")
		.action(async (email?: string) => {
			const config = readConfig();
			const serverUrl = resolveServerUrl(config);
			const client = createApiClient({ serverUrl });

			try {
				const fingerprint = getFingerprint();
				const account = await client.login(fingerprint, email);
				saveConfig({ apiKey: account.apiKey });
				console.log(`\nLogged in successfully.\n`);
				console.log(`  API key  ${account.apiKey}`);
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
