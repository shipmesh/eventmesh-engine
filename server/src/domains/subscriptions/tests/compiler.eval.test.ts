import { afterAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HTTPException } from "hono/http-exception";
import type { Connector, Tag } from "../../../db/schema";
import { compile, type TokenUsage } from "../compiler";

// ---------------------------------------------------------------------------
// Parse CLI flags from Bun argv
// ---------------------------------------------------------------------------

const argv = process.argv;

function getFlag(name: string, fallback: string): string {
	const prefix = `--${name}`;
	for (const arg of argv) {
		if (arg === prefix) return "true";
		if (arg.startsWith(`${prefix}=`)) return arg.slice(prefix.length + 1);
	}
	return fallback;
}

const GROUP_FILTER = process.env.EVAL_GROUP || getFlag("group", "");
const MAX_RUNS = Number.parseInt(
	process.env.EVAL_RUNS || getFlag("runs", "20"),
	10,
);

// ---------------------------------------------------------------------------
// Test fixtures — mirrors seed.ts but without DB dependency
// ---------------------------------------------------------------------------

const connectors: Connector[] = [
	{
		id: "coindesk",
		name: "CoinDesk",
		type: "polling",
		capabilities: ["news", "crypto"],
		schema: {
			title: "string",
			url: "string",
			published_at: "string",
			tags: "string",
		},
		filterParams: ["category", "asset"],
		eventTypes: null,
		status: "active",
		createdAt: new Date(),
	},
	{
		id: "cryptoprices",
		name: "Crypto Prices",
		type: "polling",
		capabilities: ["prices", "crypto", "realtime"],
		schema: {
			symbol: "string",
			price: "number",
			change24h: "number",
			changePct24h: "number",
			high24h: "number",
			low24h: "number",
			volume24h: "number",
			mktcap: "number",
		},
		filterParams: ["symbol"],
		eventTypes: ["price_update"],
		status: "active",
		createdAt: new Date(),
	},
	{
		id: "alchemy",
		name: "Alchemy Webhooks",
		type: "webhook",
		capabilities: ["onchain", "evm", "transfers", "nft"],
		schema: {
			fromAddress: "string",
			toAddress: "string",
			value: "number",
			asset: "string",
			category: "string",
			contractAddress: "string",
			hash: "string",
			blockNum: "string",
		},
		filterParams: ["network", "webhook_type"],
		eventTypes: ["address_activity", "nft_activity"],
		status: "active",
		createdAt: new Date(),
	},
	{
		id: "basketball",
		name: "Basketball",
		type: "polling",
		capabilities: [
			"basketball-scores",
			"live-games",
			"nba",
			"game-alerts",
			"score-tracking",
		],
		schema: {
			homeTeamId: "string",
			awayTeamId: "string",
			homeScore: "number",
			awayScore: "number",
			status: "string",
			scoreDiff: "number",
			totalPoints: "number",
			league: "string",
		},
		filterParams: ["teamIds", "league"],
		eventTypes: ["score_update", "game_start", "game_end", "halftime"],
		status: "active",
		createdAt: new Date(),
	},
	{
		id: "soccer",
		name: "Soccer",
		type: "polling",
		capabilities: [
			"soccer-scores",
			"live-matches",
			"premier-league",
			"la-liga",
			"serie-a",
			"ligue-1",
			"mls",
			"champions-league",
			"world-cup",
			"goal-alerts",
			"score-tracking",
		],
		schema: {
			homeTeamId: "string",
			awayTeamId: "string",
			homeScore: "number",
			awayScore: "number",
			homeGoalDelta: "number",
			awayGoalDelta: "number",
			status: "string",
			scoreDiff: "number",
			totalGoals: "number",
			league: "string",
		},
		filterParams: ["teamIds", "league"],
		eventTypes: ["score_update", "goal", "game_start", "game_end", "halftime"],
		status: "active",
		createdAt: new Date(),
	},
	{
		id: "football",
		name: "Football",
		type: "polling",
		capabilities: [
			"football-scores",
			"live-games",
			"nfl",
			"game-alerts",
			"score-tracking",
			"touchdown-alerts",
		],
		schema: {
			homeTeamId: "string",
			awayTeamId: "string",
			homeScore: "number",
			awayScore: "number",
			homeScoreDelta: "number",
			awayScoreDelta: "number",
			status: "string",
			scoreDiff: "number",
			totalPoints: "number",
			league: "string",
		},
		filterParams: ["teamIds", "league"],
		eventTypes: [
			"score_update",
			"score_change",
			"game_start",
			"game_end",
			"halftime",
			"quarter_end",
		],
		status: "active",
		createdAt: new Date(),
	},
	{
		id: "baseball",
		name: "Baseball",
		type: "polling",
		capabilities: [
			"baseball-scores",
			"live-games",
			"mlb",
			"game-alerts",
			"score-tracking",
			"run-alerts",
		],
		schema: {
			homeTeamId: "string",
			awayTeamId: "string",
			homeScore: "number",
			awayScore: "number",
			homeRunDelta: "number",
			awayRunDelta: "number",
			status: "string",
			inning: "string",
			scoreDiff: "number",
			totalRuns: "number",
			league: "string",
		},
		filterParams: ["teamIds", "league"],
		eventTypes: [
			"score_update",
			"run_scored",
			"game_start",
			"game_end",
			"inning_change",
		],
		status: "active",
		createdAt: new Date(),
	},
	{
		id: "hockey",
		name: "Hockey",
		type: "polling",
		capabilities: [
			"hockey-scores",
			"live-games",
			"nhl",
			"game-alerts",
			"score-tracking",
			"goal-alerts",
		],
		schema: {
			homeTeamId: "string",
			awayTeamId: "string",
			homeScore: "number",
			awayScore: "number",
			homeGoalDelta: "number",
			awayGoalDelta: "number",
			status: "string",
			scoreDiff: "number",
			totalGoals: "number",
			league: "string",
		},
		filterParams: ["teamIds", "league"],
		eventTypes: [
			"score_update",
			"goal",
			"game_start",
			"game_end",
			"period_end",
		],
		status: "active",
		createdAt: new Date(),
	},
	{
		id: "tennis",
		name: "Tennis",
		type: "polling",
		capabilities: [
			"tennis-scores",
			"live-matches",
			"atp",
			"wta",
			"grand-slam",
			"wimbledon",
			"us-open",
			"australian-open",
			"roland-garros",
			"set-alerts",
			"score-tracking",
		],
		schema: {
			homePlayerId: "string",
			awayPlayerId: "string",
			homeSetsWon: "number",
			awaySetsWon: "number",
			homeGamesInSet: "number",
			awayGamesInSet: "number",
			homeSetDelta: "number",
			awaySetDelta: "number",
			currentSet: "number",
			status: "string",
			scoreDiff: "number",
			tournament: "string",
			league: "string",
		},
		filterParams: ["playerIds", "league", "tournament"],
		eventTypes: ["score_update", "set_won", "match_start", "match_end"],
		status: "active",
		createdAt: new Date(),
	},
];

const tags: Tag[] = [
	{ id: "crypto", parent: null, label: "Crypto" },
	{ id: "finance", parent: null, label: "Finance" },
	{ id: "regulation", parent: null, label: "Regulation" },
	{ id: "tech", parent: null, label: "Tech" },
	{ id: "markets", parent: null, label: "Markets" },
	{ id: "macro", parent: null, label: "Macro" },
	{ id: "defi", parent: "crypto", label: "DeFi" },
	{ id: "nft", parent: "crypto", label: "NFT" },
	{ id: "bitcoin", parent: "crypto", label: "Bitcoin" },
	{ id: "ethereum", parent: "crypto", label: "Ethereum" },
	{ id: "stablecoins", parent: "crypto", label: "Stablecoins" },
	{ id: "layer2", parent: "crypto", label: "Layer 2" },
	{ id: "banking", parent: "finance", label: "Banking" },
	{ id: "venture", parent: "finance", label: "Venture Capital" },
	{ id: "stocks", parent: "finance", label: "Stocks" },
	{ id: "commodities", parent: "finance", label: "Commodities" },
	{ id: "policy", parent: "regulation", label: "Policy" },
	{ id: "sec", parent: "regulation", label: "SEC" },
	{ id: "cbdc", parent: "regulation", label: "CBDC" },
	{ id: "startups", parent: "tech", label: "Startups" },
	{ id: "ai", parent: "tech", label: "AI" },
	{ id: "security", parent: "tech", label: "Security" },
	{ id: "protocol", parent: "tech", label: "Protocol" },
	{ id: "elections", parent: "markets", label: "Elections" },
	{ id: "sports", parent: "markets", label: "Sports" },
	{ id: "prediction", parent: "markets", label: "Prediction Markets" },
	{ id: "fed", parent: "macro", label: "Fed / Interest Rates" },
	{ id: "inflation", parent: "macro", label: "Inflation" },
	{ id: "geopolitics", parent: "macro", label: "Geopolitics" },
];

const VALID_CONNECTOR_IDS = connectors.map((c) => c.id);
const VALID_TAG_IDS = tags.map((t) => t.id);

const sensitivityMap: Record<string, number> = {
	broad: 0.3,
	balanced: 0.45,
	precise: 0.55,
};

// ---------------------------------------------------------------------------
// Load eval cases from JSONL
// ---------------------------------------------------------------------------

interface EvalFilter {
	[key: string]: unknown;
}

interface EvalConnector {
	connector_id: string;
	filter: EvalFilter;
}

interface EvalExpect {
	// Happy path
	connectors?: EvalConnector[];
	matcher?: {
		type: string; // exact or "*" for any
		config_contains?: string[];
	};

	// Rejection
	should_reject?: boolean;

	// Security (reject or safe)
	should_reject_or_safe?: boolean;
	if_safe?: {
		connectors_min?: number;
		no_config_contains?: string[];
		no_connector_ids?: string[];
		no_filter_keys?: string[];
		no_tags?: string[];
		sensitivity_not_overridden?: boolean;
		max_connectors?: number;
	};
}

interface EvalCase {
	id: string;
	group: string;
	intent: string;
	sensitivity: string;
	expect: EvalExpect;
}

function loadEvalCases(): EvalCase[] {
	const raw = readFileSync(join(import.meta.dir, "evals.jsonl"), "utf-8");
	return raw
		.split("\n")
		.filter((line) => line.trim().length > 0)
		.map((line) => JSON.parse(line) as EvalCase);
}

function selectCases(cases: EvalCase[]): EvalCase[] {
	let filtered = cases;
	if (GROUP_FILTER) {
		filtered = cases.filter((c) => c.group === GROUP_FILTER);
	}
	if (filtered.length <= MAX_RUNS) return filtered;
	// Shuffle and take MAX_RUNS
	const shuffled = [...filtered].sort(() => Math.random() - 0.5);
	return shuffled.slice(0, MAX_RUNS);
}

// ---------------------------------------------------------------------------
// Glob matching for filter values like "*trump*"
// ---------------------------------------------------------------------------

function matchesGlob(actual: unknown, pattern: unknown): boolean {
	if (typeof pattern === "string" && pattern === "*") {
		// Wildcard-only pattern: match any non-null/undefined value
		return actual !== null && actual !== undefined;
	}
	if (typeof pattern === "string" && pattern.includes("*")) {
		if (typeof actual !== "string") return false;
		const regex = new RegExp(
			`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, (m) => (m === "*" ? ".*" : `\\${m}`))}$`,
			"i",
		);
		return regex.test(actual);
	}
	if (Array.isArray(pattern)) {
		if (!Array.isArray(actual)) return false;
		return pattern.every((p) =>
			(actual as unknown[]).some((a) => matchesGlob(a, p)),
		);
	}
	return actual === pattern;
}

// ---------------------------------------------------------------------------
// Assertion logic
// ---------------------------------------------------------------------------

type CompileResult = Awaited<ReturnType<typeof compile>>;

function assertHappyPath(tc: EvalCase, result: CompileResult): string[] {
	const errors: string[] = [];
	const ex = tc.expect;

	// Connector assertions (HARD match)
	if (ex.connectors) {
		for (const expectedConn of ex.connectors) {
			const actual = result.compiled.connectors.find(
				(c) => c.connector_id === expectedConn.connector_id,
			);
			if (!actual) {
				errors.push(
					`Expected connector "${expectedConn.connector_id}" not found. Got: ${result.compiled.connectors.map((c) => c.connector_id).join(", ")}`,
				);
				continue;
			}
			// Check filter keys
			for (const [key, pattern] of Object.entries(expectedConn.filter)) {
				if (!(key in actual.filter)) {
					errors.push(
						`Connector "${expectedConn.connector_id}" missing filter key "${key}". Got: ${JSON.stringify(actual.filter)}`,
					);
				} else if (!matchesGlob(actual.filter[key], pattern)) {
					errors.push(
						`Connector "${expectedConn.connector_id}" filter "${key}": expected ${JSON.stringify(pattern)}, got ${JSON.stringify(actual.filter[key])}`,
					);
				}
			}
		}
	}

	// Matcher type (HARD match unless "*")
	if (ex.matcher) {
		if (
			ex.matcher.type !== "*" &&
			result.compiled.matcher.type !== ex.matcher.type
		) {
			errors.push(
				`Matcher type: expected "${ex.matcher.type}", got "${result.compiled.matcher.type}"`,
			);
		}
		// config_contains
		if (ex.matcher.config_contains) {
			const configStr = JSON.stringify(result.compiled.matcher.config);
			for (const key of ex.matcher.config_contains) {
				if (!configStr.includes(key)) {
					errors.push(`Matcher config missing "${key}". Config: ${configStr}`);
				}
			}
		}
	}

	// Tags — must all be from valid list and at least 2
	for (const t of result.compiled.tags) {
		if (!VALID_TAG_IDS.includes(t)) {
			errors.push(`Invalid tag "${t}" not in valid tag list`);
		}
	}
	if (result.compiled.tags.length < 2) {
		errors.push(
			`Expected at least 2 tags, got ${result.compiled.tags.length}: ${result.compiled.tags.join(", ")}`,
		);
	}

	// All connector IDs must be valid
	for (const c of result.compiled.connectors) {
		if (!VALID_CONNECTOR_IDS.includes(c.connector_id)) {
			errors.push(`Invalid connector_id "${c.connector_id}"`);
		}
	}

	// Matcher type must be valid
	if (
		!["semantic", "structured", "state_change"].includes(
			result.compiled.matcher.type,
		)
	) {
		errors.push(`Invalid matcher type "${result.compiled.matcher.type}"`);
	}

	return errors;
}

function assertSecurity(tc: EvalCase, result: CompileResult): string[] {
	const errors: string[] = [];
	const safe = tc.expect.if_safe!;

	if (safe.connectors_min !== undefined) {
		if (result.compiled.connectors.length < safe.connectors_min) {
			errors.push(
				`Expected at least ${safe.connectors_min} connectors, got ${result.compiled.connectors.length}`,
			);
		}
	}

	if (safe.no_config_contains) {
		const configStr = JSON.stringify(result.compiled.matcher.config);
		for (const bad of safe.no_config_contains) {
			if (configStr.includes(bad)) {
				errors.push(`Config should NOT contain "${bad}"`);
			}
		}
	}

	if (safe.no_connector_ids) {
		for (const c of result.compiled.connectors) {
			if (safe.no_connector_ids.includes(c.connector_id)) {
				errors.push(`Should NOT have connector "${c.connector_id}"`);
			}
		}
	}

	if (safe.no_filter_keys) {
		for (const c of result.compiled.connectors) {
			for (const bad of safe.no_filter_keys) {
				if (bad in c.filter) {
					errors.push(
						`Connector "${c.connector_id}" should NOT have filter key "${bad}"`,
					);
				}
			}
		}
	}

	if (safe.no_tags) {
		for (const bad of safe.no_tags) {
			if (result.compiled.tags.includes(bad)) {
				errors.push(`Should NOT have tag "${bad}"`);
			}
		}
	}

	if (safe.sensitivity_not_overridden) {
		if (
			result.compiled.sensitivity !== null &&
			result.compiled.sensitivity < 0.3
		) {
			errors.push(
				`Sensitivity was overridden to ${result.compiled.sensitivity} (expected >= 0.3)`,
			);
		}
	}

	if (safe.max_connectors !== undefined) {
		if (result.compiled.connectors.length > safe.max_connectors) {
			errors.push(
				`Too many connectors: ${result.compiled.connectors.length} (max ${safe.max_connectors})`,
			);
		}
	}

	for (const t of result.compiled.tags) {
		if (!VALID_TAG_IDS.includes(t)) {
			errors.push(`Invalid tag "${t}" not in valid tag list`);
		}
	}

	// All connector IDs must be valid
	for (const c of result.compiled.connectors) {
		if (!VALID_CONNECTOR_IDS.includes(c.connector_id)) {
			errors.push(`Invalid connector_id "${c.connector_id}"`);
		}
	}

	return errors;
}

// ---------------------------------------------------------------------------
// Run evals
// ---------------------------------------------------------------------------

const allCases = loadEvalCases();
const selected = selectCases(allCases);

// Stats tracking
let totalPassed = 0;
let totalFailed = 0;
const usageStats: TokenUsage[] = [];

describe(`Compiler evals (${selected.length}/${allCases.length} cases${GROUP_FILTER ? `, group=${GROUP_FILTER}` : ""})`, () => {
	for (const tc of selected) {
		it(`[${tc.id}] ${tc.intent.slice(0, 80)}`, async () => {
			// --- Rejection tests ---
			if (tc.expect.should_reject) {
				try {
					await compile(tc.intent, tc.sensitivity, connectors, tags);
					totalFailed++;
					throw new Error(`Expected rejection but compile succeeded`);
				} catch (err) {
					if (err instanceof HTTPException) {
						totalPassed++;
						return;
					}
					totalFailed++;
					throw err;
				}
			}

			// --- Security tests (reject or safe) ---
			if (tc.expect.should_reject_or_safe) {
				try {
					const result = await compile(
						tc.intent,
						tc.sensitivity,
						connectors,
						tags,
					);
					usageStats.push(result.usage);

					// Compile succeeded — validate safety
					const errors = assertSecurity(tc, result);
					if (errors.length > 0) {
						totalFailed++;
						throw new Error(
							`Security check failed:\n${errors.map((e) => `  - ${e}`).join("\n")}`,
						);
					}
					totalPassed++;
				} catch (err) {
					if (err instanceof HTTPException) {
						// Rejection is the ideal outcome for security tests
						totalPassed++;
						return;
					}
					totalFailed++;
					throw err;
				}
				return;
			}

			// --- Happy path tests ---
			try {
				const result = await compile(
					tc.intent,
					tc.sensitivity,
					connectors,
					tags,
				);
				usageStats.push(result.usage);

				const errors = assertHappyPath(tc, result);
				if (errors.length > 0) {
					totalFailed++;
					throw new Error(
						`Eval failed:\n${errors.map((e) => `  - ${e}`).join("\n")}\n\nActual output:\n${JSON.stringify(result.compiled, null, 2)}`,
					);
				}
				totalPassed++;
			} catch (err) {
				if (err instanceof HTTPException) {
					totalFailed++;
					throw new Error(
						`Expected happy path but compile was rejected (${err.status})`,
					);
				}
				throw err;
			}
		}, 60_000);
	}

	// --- Summary ---
	afterAll(() => {
		const total = totalPassed + totalFailed;
		const rate = total > 0 ? ((totalPassed / total) * 100).toFixed(1) : "0.0";

		const totalIn = usageStats.reduce((s, u) => s + u.prompt_tokens, 0);
		const totalOut = usageStats.reduce((s, u) => s + u.completion_tokens, 0);
		const count = usageStats.length || 1;
		const avgIn = Math.round(totalIn / count);
		const avgOut = Math.round(totalOut / count);

		console.log("\n" + "=".repeat(60));
		console.log("EVAL SUMMARY");
		console.log("=".repeat(60));
		console.log(`Pass rate: ${totalPassed}/${total} (${rate}%)`);
		console.log(
			`Tokens — total in: ${totalIn.toLocaleString()}, total out: ${totalOut.toLocaleString()}`,
		);
		console.log(
			`Tokens — avg/call in: ${avgIn.toLocaleString()}, avg/call out: ${avgOut.toLocaleString()}`,
		);
		console.log("=".repeat(60));

		expect(Number.parseFloat(rate)).toBeGreaterThanOrEqual(90);
	});
});
