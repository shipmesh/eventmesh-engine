import { Hono } from "hono";
import { authService } from "./service";
import { loginSchema } from "./types";
import { loginRateLimit } from "../../middlewares/rate-limit";
import type { Account } from "../../db/schema";
import type { AccountDto, ApiResponse } from "shared";

function toDto(account: Account): AccountDto {
	return {
		id: account.id,
		apiKey: account.apiKey,
		createdAt: account.createdAt.toISOString(),
	};
}

export const authRoutes = new Hono().post(
	"/login",
	loginRateLimit(),
	async (c) => {
		let body: unknown = {};
		try {
			body = await c.req.json();
		} catch {
			// empty or missing body — treat as {}
		}
		const data = loginSchema.parse(body);
		const { account, created } = await authService.login(data);
		return c.json<ApiResponse<AccountDto>>(
			{
				success: true,
				message: created ? "Account created" : "Account retrieved",
				data: toDto(account),
			},
			created ? 201 : 200,
		);
	},
);
