import { createMiddleware } from "hono/factory";
import { logger as log } from "../lib/logger";

export const requestLogger = createMiddleware(async (c, next) => {
	const start = Date.now();
	const method = c.req.method;
	const path = c.req.path;
	const requestId = c.get("requestId") as string | undefined;

	log.info({ method, path, requestId }, `-> ${method} ${path}`);

	await next();

	const duration = Date.now() - start;
	const status = c.res.status;

	log.info(
		{ method, path, status, duration, requestId },
		`<- ${method} ${path} ${status} ${duration}ms`,
	);
});
