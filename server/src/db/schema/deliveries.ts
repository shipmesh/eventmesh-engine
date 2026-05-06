import {
	jsonb,
	pgTable,
	real,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { subscriptions } from "./subscriptions";

export const deliveries = pgTable("deliveries", {
	id: uuid("id").defaultRandom().primaryKey(),
	subscriptionId: uuid("subscription_id")
		.notNull()
		.references(() => subscriptions.id),
	eventId: text("event_id").notNull(),
	content: text("content").notNull(),
	sources: jsonb("sources").notNull(),
	matchType: text("match_type").notNull(),
	similarity: real("similarity"),
	deliveredAt: timestamp("delivered_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});

export type Delivery = typeof deliveries.$inferSelect;
export type NewDelivery = typeof deliveries.$inferInsert;
