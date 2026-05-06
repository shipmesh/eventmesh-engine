import { createMiddleware } from "hono/factory";
import { randomUUIDv7 } from "bun";

export const requestId = createMiddleware(async (c, next) => {
	const id = c.req.header("x-request-id") || randomUUIDv7();
	c.set("requestId", id);
	c.header("x-request-id", id);
	await next();
});
