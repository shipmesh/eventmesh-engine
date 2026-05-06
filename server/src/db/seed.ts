import { sql } from "drizzle-orm";
import { env } from "../config/env";
import { exampleConnectorRegistry } from "../connectors/examples";
import { getEnabledConnectorRegistry } from "../connectors/registry";
import { db } from "./index";
import { runMigrations } from "./migrate";
import { connectors, tags } from "./schema";

export async function runSeed() {
	const retiredConnectorIds = [
		"twitter",
		...exampleConnectorRegistry.map((connector) => connector.id),
	];

	for (const connectorId of retiredConnectorIds) {
		await db.execute(
			sql`delete from connector_rules where connector_id = ${connectorId}`,
		);
		await db.execute(
			sql`update subscriptions
				set status = 'expired', deleted_at = now()
				where connectors::text like ${`%"connector_id":"${connectorId}"%`}
					and deleted_at is null`,
		);
		await db.execute(sql`delete from connectors where id = ${connectorId}`);
	}

	// Upsert connectors
	await db
		.insert(connectors)
		.values(
			getEnabledConnectorRegistry(env).map((connector) => connector.config),
		)
		.onConflictDoUpdate({
			target: connectors.id,
			set: {
				name: sql`excluded.name`,
				capabilities: sql`excluded.capabilities`,
				type: sql`excluded.type`,
				schema: sql`excluded.schema`,
				filterParams: sql`excluded.filter_params`,
				eventTypes: sql`excluded.event_types`,
				status: sql`excluded.status`,
			},
		});

	// Root tags first (no parent)
	await db
		.insert(tags)
		.values([
			{ id: "crypto", parent: null, label: "Crypto" },
			{ id: "finance", parent: null, label: "Finance" },
			{ id: "regulation", parent: null, label: "Regulation" },
			{ id: "tech", parent: null, label: "Tech" },
			{ id: "markets", parent: null, label: "Markets" },
			{ id: "macro", parent: null, label: "Macro" },
		])
		.onConflictDoNothing();

	// Child tags
	await db
		.insert(tags)
		.values([
			{ id: "solana", parent: "crypto", label: "Solana" },
			{ id: "defi", parent: "crypto", label: "DeFi" },
			{ id: "nft", parent: "crypto", label: "NFT" },
			{ id: "bitcoin", parent: "crypto", label: "Bitcoin" },
			{ id: "ethereum", parent: "crypto", label: "Ethereum" },
			{ id: "stablecoins", parent: "crypto", label: "Stablecoins" },
			{ id: "layer2", parent: "crypto", label: "Layer 2" },
			{ id: "banking", parent: "finance", label: "Banking" },
			{ id: "venture", parent: "finance", label: "Venture Capital" },
			{ id: "stocks", parent: "finance", label: "Stocks" },
			{ id: "commodities", parent: "finance", label: "Commodities" },
			{ id: "policy", parent: "regulation", label: "Policy" },
			{ id: "sec", parent: "regulation", label: "SEC" },
			{ id: "cbdc", parent: "regulation", label: "CBDC" },
			{ id: "startups", parent: "tech", label: "Startups" },
			{ id: "ai", parent: "tech", label: "AI" },
			{ id: "security", parent: "tech", label: "Security" },
			{ id: "protocol", parent: "tech", label: "Protocol" },
			{ id: "elections", parent: "markets", label: "Elections" },
			{ id: "sports", parent: "markets", label: "Sports" },
			{ id: "prediction", parent: "markets", label: "Prediction Markets" },
			{ id: "fed", parent: "macro", label: "Fed / Interest Rates" },
			{ id: "inflation", parent: "macro", label: "Inflation" },
			{ id: "geopolitics", parent: "macro", label: "Geopolitics" },
		])
		.onConflictDoNothing();

	console.log("Seed complete.");
}

// Script entry point
if (import.meta.main) {
	runMigrations()
		.then(() => runSeed())
		.then(() => process.exit(0))
		.catch((err) => {
			console.error("Seed failed:", err);
			process.exit(1);
		});
}
