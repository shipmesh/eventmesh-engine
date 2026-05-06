import { Hono } from "hono";
import { requireAuth } from "../../middlewares";
import { subscriptionService, toDto } from "./service";
import { createSubscriptionSchema } from "./types";
import type { ApiResponse, SubscriptionDto } from "shared";

export const subscriptionRoutes = new Hono()
	.use("*", requireAuth)

	.post("/", async (c) => {
		const account = c.get("account");
		const body = createSubscriptionSchema.parse(await c.req.json());
		const sub = await subscriptionService.create(account.id, body);
		return c.json<ApiResponse<SubscriptionDto>>(
			{ success: true, message: "Subscription created", data: toDto(sub) },
			201,
		);
	})

	.get("/", async (c) => {
		const account = c.get("account");
		const subs = await subscriptionService.list(account.id);
		return c.json<ApiResponse<SubscriptionDto[]>>({
			success: true,
			message: "OK",
			data: subs.map(toDto),
		});
	})

	.get("/:id", async (c) => {
		const account = c.get("account");
		const sub = await subscriptionService.getById(
			account.id,
			c.req.param("id"),
		);
		return c.json<ApiResponse<SubscriptionDto>>({
			success: true,
			message: "OK",
			data: toDto(sub),
		});
	})

	.patch("/:id/pause", async (c) => {
		const account = c.get("account");
		const sub = await subscriptionService.pause(account.id, c.req.param("id"));
		return c.json<ApiResponse<SubscriptionDto>>({
			success: true,
			message: "Subscription paused",
			data: toDto(sub),
		});
	})

	.patch("/:id/resume", async (c) => {
		const account = c.get("account");
		const sub = await subscriptionService.resume(account.id, c.req.param("id"));
		return c.json<ApiResponse<SubscriptionDto>>({
			success: true,
			message: "Subscription resumed",
			data: toDto(sub),
		});
	})

	.delete("/:id", async (c) => {
		const account = c.get("account");
		await subscriptionService.delete(account.id, c.req.param("id"));
		return c.json<ApiResponse>({
			success: true,
			message: "Subscription deleted",
		});
	});
