import { MarketPoller, type MarketSnapshot } from "../market-poller/base";
import { fetchKalshiMarket, snapshotFromKalshiMarket } from "./client";

export class KalshiConnector extends MarketPoller {
	constructor() {
		super({ connectorId: "kalshi" });
	}

	async fetchSnapshot(marketId: string): Promise<MarketSnapshot | null> {
		const market = await fetchKalshiMarket(marketId);
		if (!market) return null;
		return snapshotFromKalshiMarket(market);
	}
}
