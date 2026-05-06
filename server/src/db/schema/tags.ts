import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { pgTable, text } from "drizzle-orm/pg-core";

export const tags = pgTable("tags", {
	id: text("id").primaryKey(),
	parent: text("parent").references((): AnyPgColumn => tags.id),
	label: text("label").notNull(),
});

export type Tag = typeof tags.$inferSelect;
export type NewTag = typeof tags.$inferInsert;
