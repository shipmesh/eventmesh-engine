import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type Config = {
	apiKey: string;
	serverUrl: string;
};

const CONFIG_DIR = join(homedir(), ".eventmesh");
const CONFIG_PATH = join(CONFIG_DIR, "config");

export function readConfig(): Partial<Config> {
	if (!existsSync(CONFIG_PATH)) return {};
	try {
		return JSON.parse(readFileSync(CONFIG_PATH, "utf-8"));
	} catch {
		return {};
	}
}

export function saveConfig(patch: Partial<Config>): void {
	mkdirSync(CONFIG_DIR, { recursive: true });
	const current = readConfig();
	writeFileSync(CONFIG_PATH, JSON.stringify({ ...current, ...patch }, null, 2));
}

export function resolveApiKey(config: Partial<Config>): string | undefined {
	return process.env.EVENTMESH_API_KEY ?? config.apiKey;
}

export function resolveServerUrl(config: Partial<Config>): string {
	return (
		process.env.EVENTMESH_SERVER_URL ??
		config.serverUrl ??
		"https://api.eventmesh.cc"
	);
}
