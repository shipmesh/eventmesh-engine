import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { authService } from "../domains/auth";
import type { Account } from "../db/schema";

declare module "hono" {
	interface ContextVariableMap {
		account: Account;
	}
}

export const requireAuth = createMiddleware(async (c, next) => {
	const authHeader = c.req.header("Authorization");
	const apiKeyHeader = c.req.header("X-API-Key");

	let apiKey: string | undefined;
	if (authHeader?.startsWith("Bearer ")) {
		apiKey = authHeader.slice(7);
	} else if (apiKeyHeader) {
		apiKey = apiKeyHeader;
	}

	if (!apiKey) {
		throw new HTTPException(401, { message: "Missing API key" });
	}

	const account = await authService.getAccountByApiKey(apiKey);
	if (!account) {
		throw new HTTPException(401, { message: "Invalid API key" });
	}

	c.set("account", account);
	await next();
});
