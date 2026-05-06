import path from "path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { db } from "./index";
import { logger } from "../lib/logger";

export async function runMigrations(): Promise<void> {
	try {
		await migrate(db, {
			migrationsFolder: path.join(import.meta.dirname, "migrations"),
		});
		logger.info("Database migrations completed");
	} catch (err) {
		logger.fatal({ err }, "Failed to run database migrations");
		process.exit(1);
	}
}
