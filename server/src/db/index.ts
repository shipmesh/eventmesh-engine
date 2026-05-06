import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import { env } from "../config/env";
import { logger } from "../lib/logger";
import * as schema from "./schema";

const client = postgres(env.DATABASE_URL);

export const db = drizzle(client, { schema });

export type Database = typeof db;

export async function checkDatabaseConnection(): Promise<void> {
	try {
		await db.execute(sql`SELECT 1`);
		logger.info("Database connection established");
	} catch (err) {
		logger.fatal({ err }, "Failed to connect to database");
		process.exit(1);
	}
}
