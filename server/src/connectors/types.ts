import type { NewConnector } from "../db/schema";

// Canonical normalized event shape (all connectors emit this)
export type CanonicalEvent = {
	id: string; // unique event id (deduplication key)
	connectorId: string; // "polymarket"
	type: string; // connector's event type e.g. "trade", "price_change", "market_resolved"
	timestamp: string; // ISO 8601
	meta: Record<string, unknown>; // source metadata, checked against connector filter
	text: string | null; // human-readable content for delivery payload
	fields: Record<string, unknown> | null; // structured field values for condition eval
};

export interface BaseConnector {
	start(): void;
	stop(): void;
}

export type FilterKey = {
	key: string;
	type: string;
	description: string;
	example: string;
	required?: boolean;
};

export type MatcherGuidance = {
	type: "semantic" | "structured" | "state_change";
	when: string;
	eventType?: string;
};

export type PromptExample = {
	intent: string;
	output: Record<string, unknown>;
};

export type ConnectorPrompt = {
	description: string;
	filterKeys: FilterKey[];
	matcherGuidance: MatcherGuidance[];
	rules: string[];
	examples: PromptExample[];
	filterSchema?: import("zod").ZodType;
};

export interface ConnectorNormalizerResult {
	filter: Record<string, unknown>;
	matcherConfig?: Record<string, unknown>; // merged into matcher.config
}

export interface ConnectorNormalizer {
	// Called once after compilation — resolves human names to IDs
	resolveFilter(
		filter: Record<string, unknown>,
	): Promise<ConnectorNormalizerResult>;

	// Called per event before matching — rewrites abstract fields to concrete
	preprocessMatcher(
		event: CanonicalEvent,
		matcherConfig: Record<string, unknown>,
	): Record<string, unknown>;
}

export interface ConnectorValidator {
	/** Validate a compiled filter before persisting the subscription. Throw HTTPException(422) to reject. */
	validateFilter(filter: Record<string, unknown>): Promise<void>;
}

export interface ConnectorLifecycleHooks {
	onRuleActivated?(
		connectorId: string,
		filter: Record<string, unknown>,
	): Promise<void>;
	onRuleDeactivated?(
		connectorId: string,
		filter: Record<string, unknown>,
	): Promise<void>;
}

export type ConnectorConfig = Omit<NewConnector, "createdAt">;

export type ConnectorEnvironment = typeof import("../config/env").env;

export type ConnectorDefinition = {
	id: string;
	config: ConnectorConfig;
	factory?: () => BaseConnector;
	hooks?: ConnectorLifecycleHooks;
	prompt?: ConnectorPrompt;
	normalizer?: ConnectorNormalizer;
	validator?: ConnectorValidator;
	enabledIf?: (env: ConnectorEnvironment) => boolean;
};
