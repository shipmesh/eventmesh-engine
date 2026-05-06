import { app } from "./app";
import { logger } from "./lib/logger";
import { env } from "./config/env";
import { aiProvider } from "./lib/ai";
import { checkDatabaseConnection } from "./db";
import { runMigrations } from "./db/migrate";
import { runSeed } from "./db/seed";
import { websocket } from "./ws";
import { connectorManager } from "./connectors";
import { startEventWorker, startDeliveryWorker } from "./queue";

export { app } from "./app";

// Bootstrap
await checkDatabaseConnection();
await runMigrations();
await runSeed();
logger.info({ mode: aiProvider.mode }, "Initializing AI provider");
await aiProvider.init();
startEventWorker();
startDeliveryWorker();
await connectorManager.initialize();

logger.info(`Server starting on port ${env.PORT}`);

export default {
	port: env.PORT,
	fetch: app.fetch,
	websocket,
};
