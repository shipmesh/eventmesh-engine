import { eq, and, count } from "drizzle-orm";
import { db } from "../../db";
import { subscriptions, deliveries } from "../../db/schema";
import { notDeleted } from "../../db/soft-delete";
import type { Account } from "../../db/schema";

export const accountService = {
	async getStats(account: Account) {
		const [deliveryCountRow] = await db
			.select({ count: count() })
			.from(deliveries)
			.innerJoin(subscriptions, eq(deliveries.subscriptionId, subscriptions.id))
			.where(eq(subscriptions.accountId, account.id));

		const [activeSubCountRow] = await db
			.select({ count: count() })
			.from(subscriptions)
			.where(
				and(
					eq(subscriptions.accountId, account.id),
					eq(subscriptions.status, "active"),
					notDeleted(subscriptions),
				),
			);

		return {
			id: account.id,
			totalDeliveries: deliveryCountRow?.count ?? 0,
			activeSubs: activeSubCountRow?.count ?? 0,
			createdAt: account.createdAt.toISOString(),
		};
	},
};
