import { HTTPException } from "hono/http-exception";
import OpenAI from "openai";
import { env } from "../../config/env";
import type {
	AiProvider,
	CompletionProvider,
	EmbeddingProvider,
	JsonCompletionParams,
	JsonCompletionResult,
} from "./types";

const OPENAI_EMBED_DIMENSIONS = 1536;

let client: OpenAI | null = null;

function getClient(): OpenAI {
	if (!env.OPENROUTER_API_KEY) {
		throw new HTTPException(500, { message: "OPENROUTER_API_KEY is not set" });
	}
	if (!client) {
		client = new OpenAI({
			baseURL: "https://openrouter.ai/api/v1",
			apiKey: env.OPENROUTER_API_KEY,
			maxRetries: 0,
		});
	}
	return client;
}

const completion: CompletionProvider = {
	async jsonCompletion(
		params: JsonCompletionParams,
	): Promise<JsonCompletionResult> {
		const response = await getClient().chat.completions.create({
			model: params.model,
			temperature: params.temperature ?? 0.1,
			response_format: { type: "json_object" },
			messages: [
				{ role: "system", content: params.system },
				{ role: "user", content: params.user },
			],
		});
		const content = response.choices[0]?.message.content ?? "{}";
		return {
			result: JSON.parse(content),
			usage: {
				prompt_tokens: response.usage?.prompt_tokens ?? 0,
				completion_tokens: response.usage?.completion_tokens ?? 0,
			},
		};
	},
};

const embedding: EmbeddingProvider = {
	dimensions: OPENAI_EMBED_DIMENSIONS,
	async embed(text: string): Promise<number[]> {
		const response = await getClient().embeddings.create({
			model: "text-embedding-3-small",
			input: text,
		});
		const vec = response.data[0]?.embedding;
		if (!vec) throw new Error("OpenRouter embeddings returned no vector");
		return vec;
	},
};

export const openRouterProvider: AiProvider = {
	mode: "openrouter",
	completion,
	embedding,
	async init() {
		if (!env.OPENROUTER_API_KEY) {
			throw new Error("OPENROUTER_API_KEY is required when IS_LOCAL=false");
		}
	},
};
