import { HTTPException } from "hono/http-exception";
import { logger } from "../../lib/logger";
import type {
	CanonicalEvent,
	ConnectorNormalizer,
	ConnectorNormalizerResult,
} from "../types";
import { protocolsCache } from "./cache";

export const defillamaNormalizer: ConnectorNormalizer = {
	async resolveFilter(
		filter: Record<string, unknown>,
	): Promise<ConnectorNormalizerResult> {
		const resolved = { ...filter };

		if (typeof filter.protocol === "string" && filter.protocol.length > 0) {
			const query = filter.protocol;
			logger.info({ query }, "DefiLlama: resolveFilter called");

			const match = await protocolsCache.resolve(query);
			if (!match) {
				throw new HTTPException(422, {
					message: `Protocol "${query}" not found on DefiLlama`,
				});
			}
			resolved.protocol = match.slug;
		}

		return { filter: resolved };
	},

	preprocessMatcher(
		_event: CanonicalEvent,
		matcherConfig: Record<string, unknown>,
	): Record<string, unknown> {
		return matcherConfig;
	},
};
