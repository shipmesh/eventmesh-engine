import { MarketPoller, type MarketSnapshot } from "../market-poller/base";
import { fetchPolymarketMarket, snapshotFromGammaMarket } from "./client";

export class PolymarketConnector extends MarketPoller {
	constructor() {
		super({ connectorId: "polymarket" });
	}

	async fetchSnapshot(marketId: string): Promise<MarketSnapshot | null> {
		const market = await fetchPolymarketMarket(marketId);
		if (!market) return null;
		return snapshotFromGammaMarket(market);
	}
}
