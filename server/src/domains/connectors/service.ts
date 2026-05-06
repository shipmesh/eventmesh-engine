import { eq } from "drizzle-orm";
import { db } from "../../db";
import { connectors } from "../../db/schema";

export const connectorService = {
	async list() {
		return db
			.select()
			.from(connectors)
			.where(eq(connectors.status, "active"))
			.orderBy(connectors.id);
	},
};
