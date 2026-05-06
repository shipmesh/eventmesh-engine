import type { MarketSnapshot } from "../market-poller/base";

const KALSHI_API_BASE = "https://api.elections.kalshi.com/trade-api/v2";
const FETCH_TIMEOUT_MS = 10_000;

interface KalshiMarket {
	ticker: string;
	status?: string;
	last_price_dollars?: string | number | null;
	yes_bid_dollars?: string | number | null;
	yes_ask_dollars?: string | number | null;
	volume_fp?: string | number | null;
	volume_24h_fp?: string | number | null;
	result?: string;
	settlement_value_dollars?: string | number | null;
}

interface KalshiMarketResponse {
	market?: KalshiMarket;
}

const RESOLVED_STATUSES = new Set([
	"determined",
	"disputed",
	"amended",
	"finalized",
	"settled",
]);

export async function fetchKalshiMarket(
	ticker: string,
): Promise<KalshiMarket | null> {
	const url = `${KALSHI_API_BASE}/markets/${encodeURIComponent(ticker)}`;
	const res = await fetch(url, {
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (res.status === 404) return null;
	if (!res.ok) {
		throw new Error(`Kalshi API ${res.status} for ticker ${ticker}`);
	}
	const json = (await res.json()) as KalshiMarketResponse;
	return json.market ?? null;
}

export function snapshotFromKalshiMarket(
	market: KalshiMarket,
): MarketSnapshot | null {
	const last = toNumber(market.last_price_dollars);
	const bid = toNumber(market.yes_bid_dollars);
	const ask = toNumber(market.yes_ask_dollars);
	const price =
		last ?? (bid !== null && ask !== null ? (bid + ask) / 2 : (bid ?? ask));

	const volume24h = toNumber(market.volume_24h_fp);

	const status = market.status ?? "";
	const resolved = RESOLVED_STATUSES.has(status);

	const resolution = resolved
		? {
				outcome: market.result ?? null,
				resolvedBy: "kalshi",
				finalPrice: toNumber(market.settlement_value_dollars) ?? price,
			}
		: undefined;

	return { price, volume24h, resolved, resolution };
}

function toNumber(v: string | number | null | undefined): number | null {
	if (v === null || v === undefined) return null;
	const n = typeof v === "number" ? v : Number(v);
	return Number.isFinite(n) ? n : null;
}
