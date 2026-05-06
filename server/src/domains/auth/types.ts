import { z } from "zod";

export const loginSchema = z.object({
	email: z.string().email().optional(),
	// Required so that each call is deduplicated against an existing row.
	fingerprint: z.string().min(8),
});
