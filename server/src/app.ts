import { Hono } from "hono";
import { cors } from "hono/cors";
import { swaggerUI } from "@hono/swagger-ui";
import { requestId, requestLogger, errorHandler } from "./middlewares";
import { authRoutes } from "./domains/auth";
import { subscriptionRoutes } from "./domains/subscriptions";
import { accountRoutes } from "./domains/account";
import { connectorRoutes } from "./domains/connectors";
import { wsUpgradeHandler } from "./ws";
import { apiDoc } from "./docs/openapi";
import type { ApiResponse } from "shared";

export const app = new Hono()
	.use("*", requestId)
	.use("*", requestLogger)
	.use("*", cors())
	.onError(errorHandler)

	// OpenAPI spec + Swagger UI
	.get("/api-doc", (c) => c.json(apiDoc))
	.get(
		"/docs",
		// @ts-ignore swaggerUI env type mismatch with chained Hono
		swaggerUI({ url: "/api-doc" }),
	)

	// Health check
	.get("/health", (c) => c.json<ApiResponse>({ success: true, message: "OK" }))

	// WebSocket
	.get("/ws", wsUpgradeHandler)

	// Domain routes
	.route("/auth", authRoutes)
	.route("/api/subscriptions", subscriptionRoutes)
	.route("/api/account", accountRoutes)
	.route("/api/connectors", connectorRoutes);
