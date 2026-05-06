import { cosineSimilarity } from "../lib/embeddings";
import type { CanonicalEvent } from "../connectors/types";
import type { Subscription } from "../db/schema";

export type MatchResult = {
	matched: boolean;
	type: string;
	similarity: number | null;
};

type ComparisonOp = ">" | "<" | ">=" | "<=" | "==" | "!=";

const MONGO_OP_MAP: Record<string, ComparisonOp> = {
	$gt: ">",
	$gte: ">=",
	$lt: "<",
	$lte: "<=",
	$eq: "==",
	$ne: "!=",
};

type SimpleCondition = {
	kind: "simple";
	field: string;
	op: ComparisonOp;
	value: unknown;
};
type OrGroup = { kind: "or"; branches: SimpleCondition[][] };
type ConditionNode = SimpleCondition | OrGroup;

function evalCondition(
	fieldValue: unknown,
	op: ComparisonOp,
	target: unknown,
): boolean {
	const a = Number(fieldValue);
	const b = Number(target);

	switch (op) {
		case ">":
			return a > b;
		case "<":
			return a < b;
		case ">=":
			return a >= b;
		case "<=":
			return a <= b;
		case "==":
			return fieldValue === target || a === b;
		case "!=":
			return fieldValue !== target && a !== b;
	}
}

/** Parses a single non-$or condition entry into SimpleCondition(s). */
function parseSingleEntry(entry: Record<string, unknown>): SimpleCondition[] {
	const result: SimpleCondition[] = [];
	for (const [field, constraint] of Object.entries(entry)) {
		if (typeof constraint === "object" && constraint !== null) {
			for (const [mongoOp, value] of Object.entries(
				constraint as Record<string, unknown>,
			)) {
				const op = MONGO_OP_MAP[mongoOp];
				if (op) result.push({ kind: "simple", field, op, value });
			}
		} else {
			// Direct equality: { price: 100 }
			result.push({ kind: "simple", field, op: "==", value: constraint });
		}
	}
	return result;
}

/**
 * Parses conditions stored as MongoDB-style objects into ConditionNodes.
 *
 * Plain entries: [{ price: { $gte: 68500 } }] → SimpleCondition (AND'd together)
 * $or entries:   [{ $or: [{ fromAddress: "X" }, { toAddress: "X" }] }] → OrGroup
 */
function parseConditions(raw: unknown[]): ConditionNode[] {
	const result: ConditionNode[] = [];

	for (const entry of raw) {
		if (typeof entry !== "object" || entry === null) continue;
		const obj = entry as Record<string, unknown>;

		// Detect $or group
		if ("$or" in obj && Array.isArray(obj.$or)) {
			const branches: SimpleCondition[][] = [];
			for (const branch of obj.$or) {
				if (typeof branch === "object" && branch !== null) {
					const parsed = parseSingleEntry(branch as Record<string, unknown>);
					if (parsed.length > 0) branches.push(parsed);
				}
			}
			if (branches.length > 0) {
				result.push({ kind: "or", branches });
			}
			continue;
		}

		// Regular condition(s)
		for (const cond of parseSingleEntry(obj)) {
			result.push(cond);
		}
	}

	return result;
}

/** Evaluates a single ConditionNode against event fields. */
function evalNode(
	node: ConditionNode,
	fields: Record<string, unknown>,
): boolean {
	if (node.kind === "simple") {
		return evalCondition(fields[node.field], node.op, node.value);
	}
	// kind === "or": at least one branch must fully match
	return node.branches.some((branch) =>
		branch.every((cond) =>
			evalCondition(fields[cond.field], cond.op, cond.value),
		),
	);
}

export function runMatcher(
	event: CanonicalEvent,
	sub: Subscription,
	eventEmbedding?: number[] | null,
): MatchResult | null {
	const matcher = sub.matcher as {
		type: string;
		config: Record<string, unknown>;
	};
	if (matcher.type === "state_change") {
		const eventType = matcher.config.event_type as string | undefined;
		if (!eventType) return null;
		return {
			matched: event.type === eventType,
			type: "state_change",
			similarity: null,
		};
	}

	if (matcher.type === "structured") {
		const rawConditions = (matcher.config.conditions as unknown[]) ?? [];
		const conditions = parseConditions(rawConditions);
		if (conditions.length === 0) return null;
		if (!event.fields)
			return { matched: false, type: "structured", similarity: null };

		const matched = conditions.every((node) => evalNode(node, event.fields!));

		return { matched, type: "structured", similarity: null };
	}

	if (matcher.type === "semantic") {
		if (!eventEmbedding || !sub.embedding) return null;
		const subVec = sub.embedding as number[];
		// Subscription was compiled in a different AI mode (e.g. embedding from
		// OpenAI 1536-dim, current provider is 768-dim). Skip rather than emit
		// nonsense scores from mismatched vectors.
		if (subVec.length !== eventEmbedding.length) return null;
		const score = cosineSimilarity(eventEmbedding, subVec);
		const threshold = sub.sensitivity ?? 0.45;
		return { matched: score >= threshold, type: "semantic", similarity: score };
	}

	return null;
}
