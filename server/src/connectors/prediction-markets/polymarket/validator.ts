import { HTTPException } from "hono/http-exception";
import type { ConnectorValidator } from "../../types";
import { fetchPolymarketMarket } from "./client";

const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const MIN_WINDOW_SECONDS = 60;
const MAX_WINDOW_SECONDS = 60 * 60;

export const polymarketValidator: ConnectorValidator = {
	async validateFilter(filter: Record<string, unknown>): Promise<void> {
		const { market_id, window_seconds } = filter;

		if (typeof market_id !== "string" || !SLUG_REGEX.test(market_id)) {
			throw new HTTPException(422, {
				message: `Invalid market_id "${String(market_id)}" — must be a Polymarket market slug (lowercase letters, digits, hyphens)`,
			});
		}

		if (window_seconds !== undefined) {
			if (
				typeof window_seconds !== "number" ||
				!Number.isInteger(window_seconds) ||
				window_seconds < MIN_WINDOW_SECONDS ||
				window_seconds > MAX_WINDOW_SECONDS
			) {
				throw new HTTPException(422, {
					message: `Invalid window_seconds — must be an integer between ${MIN_WINDOW_SECONDS} and ${MAX_WINDOW_SECONDS}`,
				});
			}
		}

		let market: Awaited<ReturnType<typeof fetchPolymarketMarket>>;
		try {
			market = await fetchPolymarketMarket(market_id);
		} catch (err) {
			throw new HTTPException(422, {
				message: `Could not validate Polymarket market_id "${market_id}": ${(err as Error).message}`,
			});
		}
		if (!market) {
			throw new HTTPException(422, {
				message: `Polymarket market "${market_id}" not found`,
			});
		}
	},
};
