import type { Context, Next } from "hono";
import type { ApiResponse } from "shared";

const loginTimestamps = new Map<string, number>();

const CLEANUP_INTERVAL = 60_000;
let lastCleanup = Date.now();

function cleanup(windowMs: number) {
	const now = Date.now();
	if (now - lastCleanup < CLEANUP_INTERVAL) return;
	lastCleanup = now;
	for (const [ip, ts] of loginTimestamps) {
		if (now - ts > windowMs) {
			loginTimestamps.delete(ip);
		}
	}
}

export function loginRateLimit(windowSeconds = 600) {
	const windowMs = windowSeconds * 1000;

	return async (c: Context, next: Next) => {
		cleanup(windowMs);

		const ip =
			c.req.header("cf-connecting-ip") ??
			c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
			c.req.header("x-real-ip")?.trim();

		// Callers with no forwarding header (direct/internal connections,
		// misconfigured proxies) used to bypass the limiter entirely, which
		// turned /auth/login into an unthrottled credit farm. Bucket them all
		// under a shared key instead so the limit still applies.
		const bucketKey = ip || "__no_ip__";

		const now = Date.now();
		const lastAttempt = loginTimestamps.get(bucketKey);

		if (lastAttempt && now - lastAttempt < windowMs) {
			const retryAfter = Math.ceil((windowMs - (now - lastAttempt)) / 1000);
			return c.json<ApiResponse<null>>(
				{
					success: false,
					message: `Too many login attempts. Try again in ${retryAfter} seconds.`,
					data: null,
				},
				429,
			);
		}

		loginTimestamps.set(bucketKey, now);
		await next();
	};
}

/** Reset state — for testing only */
export function _resetRateLimitState() {
	loginTimestamps.clear();
}
