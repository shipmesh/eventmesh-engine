export interface TokenUsage {
	prompt_tokens: number;
	completion_tokens: number;
}

export interface JsonCompletionParams {
	model: string;
	system: string;
	user: string;
	temperature?: number;
}

export interface JsonCompletionResult {
	result: unknown;
	usage: TokenUsage;
}

export interface CompletionProvider {
	jsonCompletion(params: JsonCompletionParams): Promise<JsonCompletionResult>;
}

export interface EmbeddingProvider {
	embed(text: string): Promise<number[]>;
	readonly dimensions: number;
}

export interface AiProvider {
	readonly mode: "local" | "openrouter";
	readonly completion: CompletionProvider;
	readonly embedding: EmbeddingProvider;
	/** Eager initialization (load models, validate keys). Safe to call multiple times. */
	init(): Promise<void>;
}
