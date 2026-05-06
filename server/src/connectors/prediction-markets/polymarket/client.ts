import type { MarketSnapshot } from "../market-poller/base";

const GAMMA_API_BASE = "https://gamma-api.polymarket.com";
const FETCH_TIMEOUT_MS = 10_000;

interface GammaMarket {
	id: string;
	question?: string;
	closed?: boolean;
	active?: boolean;
	outcomes?: string;
	outcomePrices?: string;
	volumeNum?: number;
	volume24hr?: number;
	umaResolutionStatus?: string;
	resolvedBy?: string;
}

export async function fetchPolymarketMarket(
	slug: string,
): Promise<GammaMarket | null> {
	const url = `${GAMMA_API_BASE}/markets/slug/${encodeURIComponent(slug)}`;
	const res = await fetch(url, {
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (res.status === 404) return null;
	if (!res.ok) {
		throw new Error(`Polymarket Gamma API ${res.status} for slug ${slug}`);
	}
	return (await res.json()) as GammaMarket;
}

export function snapshotFromGammaMarket(
	market: GammaMarket,
): MarketSnapshot | null {
	const yesPrice = parseYesPrice(market.outcomePrices);
	const volume24h =
		typeof market.volume24hr === "number" ? market.volume24hr : null;

	const resolved = market.umaResolutionStatus === "resolved";

	const resolution = resolved
		? {
				outcome: parseResolvedOutcome(market.outcomes, market.outcomePrices),
				resolvedBy: market.resolvedBy ?? null,
				finalPrice: yesPrice,
			}
		: undefined;

	return { price: yesPrice, volume24h, resolved, resolution };
}

function parseYesPrice(outcomePrices: string | undefined): number | null {
	if (!outcomePrices) return null;
	try {
		const parsed = JSON.parse(outcomePrices) as unknown;
		if (!Array.isArray(parsed) || parsed.length === 0) return null;
		const first = parsed[0];
		const num = typeof first === "string" ? Number(first) : Number(first);
		return Number.isFinite(num) ? num : null;
	} catch {
		return null;
	}
}

function parseResolvedOutcome(
	outcomes: string | undefined,
	outcomePrices: string | undefined,
): string | null {
	if (!outcomes || !outcomePrices) return null;
	try {
		const labels = JSON.parse(outcomes) as unknown;
		const prices = JSON.parse(outcomePrices) as unknown;
		if (!Array.isArray(labels) || !Array.isArray(prices)) return null;
		// On a resolved binary market, the winning outcome's price is 1 (or close to it)
		let winnerIdx = -1;
		let winnerPrice = -Infinity;
		for (let i = 0; i < prices.length; i++) {
			const p = Number(prices[i]);
			if (Number.isFinite(p) && p > winnerPrice) {
				winnerPrice = p;
				winnerIdx = i;
			}
		}
		if (winnerIdx < 0) return null;
		const label = labels[winnerIdx];
		return typeof label === "string" ? label : null;
	} catch {
		return null;
	}
}
