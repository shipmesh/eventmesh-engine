import {
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { isNull } from "drizzle-orm";
import { connectors } from "./connectors";

export const connectorRules = pgTable(
	"connector_rules",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		connectorId: text("connector_id")
			.notNull()
			.references(() => connectors.id),
		filter: jsonb("filter").notNull(),
		refCount: integer("ref_count").notNull().default(1),
		activatedAt: timestamp("activated_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
	},
	(table) => [
		index("idx_connector_rules_active")
			.on(table.connectorId)
			.where(isNull(table.deactivatedAt)),
	],
);

export type ConnectorRule = typeof connectorRules.$inferSelect;
export type NewConnectorRule = typeof connectorRules.$inferInsert;
