import { z } from "zod";

const envSchema = z.object({
	// ─── Required ────────────────────────────────────────────────────────
	// Postgres connection. Must have the `pgvector` extension available.
	DATABASE_URL: z
		.string()
		.default("postgres://postgres:postgres@localhost:5432/app"),
	// Redis connection (used by BullMQ event + delivery queues).
	REDIS_URL: z.string().default("redis://localhost:6379"),

	// ─── Required unless IS_LOCAL=true ───────────────────────────────────
	// OpenRouter is used for the subscription compiler and embeddings.
	// When IS_LOCAL=true the server uses on-device QVAC + llama.cpp instead.
	OPENROUTER_API_KEY: z.string().optional(),
	IS_LOCAL: z
		.string()
		.default("false")
		.transform((v) => v === "true" || v === "1"),

	// ─── Server runtime (optional) ───────────────────────────────────────
	NODE_ENV: z
		.enum(["development", "production", "test"])
		.default("development"),
	PORT: z.coerce.number().default(3000),
	LOG_LEVEL: z
		.enum(["fatal", "error", "warn", "info", "debug", "trace"])
		.default("info"),
	PUBLIC_URL: z.url().optional(),

	// ─── Connector keys (optional — enable individual connectors) ────────
	// Helius: required for the `sol-defi` example connector (Orca + Raydium).
	HELIUS_API_KEY: z.string().optional(),
	// Alchemy: required for the `alchemy` example connector (EVM + Solana webhooks).
	ALCHEMY_AUTH_TOKEN: z.string().optional(),
	// CryptoCompare: required for the `coindesk` example connector.
	CRYPTOCOMPARE_API_KEY: z.string().optional(),
	// thenewsapi.com: required for the `news` example connector.
	NEWSAPI_API_KEY: z.string().optional(),

	// ─── Compiler tuning (optional) ──────────────────────────────────────
	COMPILER_ROUTER_MODEL: z.string().default("openai/gpt-oss-20b"),
	COMPILER_SPECIALIST_MODEL: z.string().default("openai/gpt-oss-20b"),
	// Minimum fuzzy match score (0..1) for connector entity resolution
	// (sports team/league lookup, defillama protocol lookup, etc.).
	FUZZY_MATCH_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.4),

	// ─── Sports dry-run replay (optional, for deterministic local tests) ─
	BASKETBALL_DRY_RUN_FILE: z.string().optional(),
	SOCCER_DRY_RUN_FILE: z.string().optional(),
	FOOTBALL_DRY_RUN_FILE: z.string().optional(),
	BASEBALL_DRY_RUN_FILE: z.string().optional(),
	HOCKEY_DRY_RUN_FILE: z.string().optional(),
	TENNIS_DRY_RUN_FILE: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
	const parsed = envSchema.safeParse(process.env);
	if (!parsed.success) {
		console.error("Invalid environment variables:", parsed.error.format());
		process.exit(1);
	}
	return parsed.data;
}

export const env = loadEnv();
