import type { ConnectorDto, SubscriptionDto } from "shared";

export function label(
	key: string,
	value: string | number | null | undefined,
	width = 14,
): string {
	return `  ${key.padEnd(width)}${value ?? "—"}`;
}

export function printSubscription(
	sub: SubscriptionDto,
	connectorMap?: Record<string, string>,
): void {
	console.log(`\nSubscription ${sub.id}\n`);
	console.log(label("Intent", sub.rawIntent));
	console.log(label("Status", sub.status));
	console.log(label("Match type", sub.matcher.type));
	console.log(label("Sensitivity", sub.sensitivity ?? "—"));
	const limitStr =
		sub.limit != null
			? `${sub.limit} deliveries (${sub.deliveryCount} used)`
			: "unlimited";
	console.log(label("Limit", limitStr));
	console.log(
		label(
			"Delivery",
			sub.deliveryEndpoint
				? `${sub.deliveryMethod} → ${sub.deliveryEndpoint}`
				: sub.deliveryMethod,
		),
	);
	console.log(
		label("Tags", sub.tags.length ? `[${sub.tags.join(", ")}]` : "[]"),
	);
	console.log(label("Created", sub.createdAt));

	if (sub.connectors.length > 0) {
		console.log("\nSources:");
		for (const c of sub.connectors) {
			const name = connectorMap?.[c.connector_id] ?? c.connector_id;
			const filter = JSON.stringify(c.filter);
			console.log(`  ${name.padEnd(14)} filter: ${filter}`);
		}
	}
	console.log();
}

export function printTable(
	rows: string[][],
	cols: { header: string; width: number }[],
): void {
	const header = cols.map((c) => c.header.padEnd(c.width)).join("  ");
	console.log(`\n  ${header}`);
	for (const row of rows) {
		const line = cols.map((c, i) => (row[i] ?? "").padEnd(c.width)).join("  ");
		console.log(`  ${line}`);
	}
	console.log();
}

export function confirm(message: string): boolean {
	const answer = prompt(`${message} [y/N] `);
	return answer?.toLowerCase() === "y";
}
