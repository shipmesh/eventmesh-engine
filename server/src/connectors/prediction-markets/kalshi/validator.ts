import { HTTPException } from "hono/http-exception";
import type { ConnectorValidator } from "../../types";
import { fetchKalshiMarket } from "./client";

const TICKER_REGEX = /^[A-Z0-9_-]+$/;
const MIN_WINDOW_SECONDS = 60;
const MAX_WINDOW_SECONDS = 60 * 60;

export const kalshiValidator: ConnectorValidator = {
	async validateFilter(filter: Record<string, unknown>): Promise<void> {
		const { market_id, window_seconds } = filter;

		if (typeof market_id !== "string" || !TICKER_REGEX.test(market_id)) {
			throw new HTTPException(422, {
				message: `Invalid market_id "${String(market_id)}" — must be a Kalshi market ticker (uppercase letters, digits, "-", "_")`,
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

		let market: Awaited<ReturnType<typeof fetchKalshiMarket>>;
		try {
			market = await fetchKalshiMarket(market_id);
		} catch (err) {
			throw new HTTPException(422, {
				message: `Could not validate Kalshi ticker "${market_id}": ${(err as Error).message}`,
			});
		}
		if (!market) {
			throw new HTTPException(422, {
				message: `Kalshi market "${market_id}" not found`,
			});
		}
	},
};
