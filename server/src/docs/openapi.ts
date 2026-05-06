import { env } from "../config/env";

export const apiDoc = {
	openapi: "3.1.0",
	info: {
		title: "Eventmesh API",
		version: "1.0.0",
		description: "Real-time event subscription service",
	},
	servers: [{ url: `http://localhost:${env.PORT}` }],
	paths: {
		"/health": {
			get: {
				tags: ["System"],
				summary: "Health check",
				responses: {
					"200": { description: "Service is healthy" },
				},
			},
		},
	},
	components: {
		securitySchemes: {
			BearerAuth: {
				type: "http" as const,
				scheme: "bearer",
			},
		},
		schemas: {},
	},
};
