import { logger } from "../../lib/logger";
import type { DefiLlamaProtocol } from "./types";

const PROTOCOLS_URL = "https://api.llama.fi/protocols";

export async function fetchProtocols(): Promise<DefiLlamaProtocol[]> {
	const res = await fetch(PROTOCOLS_URL);
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		logger.error(
			{ status: res.status, body: body.slice(0, 500) },
			"DefiLlama: fetch protocols failed",
		);
		return [];
	}
	const json = (await res.json()) as DefiLlamaProtocol[];
	if (!Array.isArray(json)) {
		logger.error("DefiLlama: /protocols response is not an array");
		return [];
	}
	return json;
}
