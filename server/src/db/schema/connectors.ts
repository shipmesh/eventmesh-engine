import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const connectors = pgTable("connectors", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	type: text("type").notNull(),
	capabilities: text("capabilities").array().notNull(),
	schema: jsonb("schema").notNull().$type<Record<string, string>>(),
	filterParams: text("filter_params").array().notNull(),
	eventTypes: text("event_types").array(),
	status: text("status").notNull().default("active"),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});

export type Connector = typeof connectors.$inferSelect;
export type NewConnector = typeof connectors.$inferInsert;
