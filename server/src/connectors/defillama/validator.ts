import { HTTPException } from "hono/http-exception";
import type { ConnectorValidator } from "../types";
import { protocolsCache } from "./cache";

export const defillamaValidator: ConnectorValidator = {
	async validateFilter(filter: Record<string, unknown>): Promise<void> {
		const { protocol } = filter;

		if (typeof protocol !== "string" || protocol.length === 0) {
			throw new HTTPException(422, {
				message: "DefiLlama filter requires a 'protocol' string",
			});
		}

		// At this point the normalizer has already replaced `protocol` with the
		// canonical DefiLlama slug — verify it actually exists in the cache.
		await protocolsCache.ensureLoaded();
		const match = protocolsCache.getBySlug(protocol);
		if (!match) {
			throw new HTTPException(422, {
				message: `DefiLlama protocol slug "${protocol}" not found`,
			});
		}
	},
};
