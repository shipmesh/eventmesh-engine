import {
	jsonb,
	pgTable,
	text,
	timestamp,
	unique,
	uuid,
} from "drizzle-orm/pg-core";

export const webhookRegistrations = pgTable(
	"webhook_registrations",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		alchemyWebhookId: text("alchemy_webhook_id").notNull().unique(),
		webhookType: text("webhook_type").notNull(),
		network: text("network").notNull(),
		addresses: text("addresses").array().default([]),
		nftFilters: jsonb("nft_filters").default([]),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(table) => [unique("uq_type_network").on(table.webhookType, table.network)],
);

export type WebhookRegistration = typeof webhookRegistrations.$inferSelect;
export type NewWebhookRegistration = typeof webhookRegistrations.$inferInsert;
