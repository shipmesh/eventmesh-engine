import { z } from "zod";
import { isSafeWebhookUrl } from "../../lib/url-safety";

export const createSubscriptionSchema = z.object({
	intent: z.string().min(1),
	sensitivity: z
		.union([z.enum(["broad", "balanced", "precise"]), z.number().min(0).max(1)])
		.optional()
		.default("balanced"),
	limit: z.number().int().positive().optional(),
	webhook: z
		.string()
		.url()
		.refine(isSafeWebhookUrl, {
			message:
				"Webhook URL must be http(s) and point to a public host (no loopback/private/metadata addresses)",
		})
		.optional(),
	isActive: z.boolean().optional(),
});

export type CreateSubscriptionInput = z.infer<typeof createSubscriptionSchema>;
