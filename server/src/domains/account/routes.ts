import { Hono } from "hono";
import { requireAuth } from "../../middlewares";
import { accountService } from "./service";
import type { ApiResponse, AccountStatsDto } from "shared";

export const accountRoutes = new Hono()
	.use("*", requireAuth)

	.get("/", async (c) => {
		const account = c.get("account");
		const stats = await accountService.getStats(account);
		return c.json<ApiResponse<AccountStatsDto>>({
			success: true,
			message: "OK",
			data: stats,
		});
	});
