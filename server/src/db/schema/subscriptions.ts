import {
	customType,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	real,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { isNull } from "drizzle-orm";
import { accounts } from "./accounts";

// Variable-dimension pgvector. AI provider mode determines vector length at
// runtime (OpenAI = 1536, embeddinggemma-300m = 768, etc.) so we don't bind
// a fixed dimension to the column. matcher.ts skips comparisons when an
// event vector and a stored vector disagree on length.
const vectorAny = customType<{ data: number[]; driverData: string }>({
	dataType() {
		return "vector";
	},
	toDriver(value: number[]): string {
		return `[${value.join(",")}]`;
	},
	fromDriver(value: string): number[] {
		if (Array.isArray(value)) return value as number[];
		return JSON.parse(value);
	},
});

export const subscriptionStatusEnum = pgEnum("subscription_status", [
	"paused",
	"active",
	"expired",
]);

export const subscriptions = pgTable(
	"subscriptions",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		accountId: uuid("account_id")
			.notNull()
			.references(() => accounts.id),
		rawIntent: text("raw_intent").notNull(),
		connectors: jsonb("connectors").notNull(),
		matcher: jsonb("matcher").notNull(),
		tags: text("tags").array().notNull(),
		sensitivity: real("sensitivity"),
		limit: integer("limit"),
		deliveryCount: integer("delivery_count").notNull().default(0),
		deliveryMethod: text("delivery_method").notNull(),
		deliveryEndpoint: text("delivery_endpoint"),
		embedding: vectorAny("embedding"),
		status: subscriptionStatusEnum("status").notNull().default("paused"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		deletedAt: timestamp("deleted_at", { withTimezone: true }),
	},
	(table) => [
		index("idx_subscriptions_not_deleted")
			.on(table.accountId, table.status)
			.where(isNull(table.deletedAt)),
	],
);

export type Subscription = typeof subscriptions.$inferSelect;
export type NewSubscription = typeof subscriptions.$inferInsert;
