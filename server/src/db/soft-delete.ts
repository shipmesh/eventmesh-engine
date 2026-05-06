import { isNull } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

/**
 * Returns a WHERE condition that filters out soft-deleted rows.
 * Usage: db.select().from(users).where(notDeleted(users))
 */
export function notDeleted<T extends { deletedAt: PgColumn }>(table: T) {
	return isNull(table.deletedAt);
}
