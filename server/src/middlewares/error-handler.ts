import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { ZodError } from "zod";
import { logger } from "../lib/logger";
import type { ApiResponse } from "shared";

export const errorHandler: ErrorHandler = (err, c) => {
	const requestId = c.get("requestId") as string | undefined;

	if (err instanceof ZodError) {
		logger.warn({ issues: err.issues, requestId }, "Validation error");
		return c.json<ApiResponse>(
			{
				success: false,
				message: "Validation error",
				data: err.issues,
			},
			400,
		);
	}

	if (err instanceof HTTPException) {
		logger.warn(
			{ status: err.status, message: err.message, requestId },
			`HTTP Exception: ${err.message}`,
		);
		return c.json<ApiResponse>(
			{
				success: false,
				message: err.message,
			},
			err.status,
		);
	}

	logger.error({ err, requestId }, `Unhandled error: ${err.message}`);

	return c.json<ApiResponse>(
		{
			success: false,
			message: "Internal server error",
		},
		500,
	);
};
