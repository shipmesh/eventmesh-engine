import { eq, and, sql } from "drizzle-orm";
import { db } from "../../db";
import { accounts } from "../../db/schema";
import { notDeleted } from "../../db/soft-delete";

function generateApiKey(): string {
	const bytes = new Uint8Array(16);
	crypto.getRandomValues(bytes);
	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
		"",
	);
	return `em_${hex}`;
}

export const authService = {
	async login(data: { email?: string; fingerprint: string }) {
		const apiKey = generateApiKey();
		const [account] = await db
			.insert(accounts)
			.values({
				apiKey,
				email: data.email ?? null,
				fingerprint: data.fingerprint,
			})
			.onConflictDoUpdate({
				target: accounts.fingerprint,
				set: { email: data.email ?? sql`"accounts"."email"` },
			})
			.returning();
		// If the returned apiKey differs from what we generated, it was an existing row
		const created = account!.apiKey === apiKey;
		return { account: account!, created };
	},

	async getAccountByApiKey(apiKey: string) {
		const [account] = await db
			.select()
			.from(accounts)
			.where(and(eq(accounts.apiKey, apiKey), notDeleted(accounts)));
		return account ?? null;
	},
};
