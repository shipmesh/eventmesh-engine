import { completion, embed, loadModel, QWEN3_1_7B_INST_Q4_SHARD, EMBEDDINGGEMMA_300M_Q4_0 } from "@qvac/sdk";
import { logger } from "../logger";
import type {
	AiProvider,
	CompletionProvider,
	EmbeddingProvider,
	JsonCompletionParams,
	JsonCompletionResult,
} from "./types";

const JSON_HINT =
	"Respond with ONLY a single valid JSON object. No prose, no code fences, no commentary.";

const LLM_CTX_SIZE = 8192;

let llmId: string | null = null;
let embedId: string | null = null;
let embedDimensions = 0;
let initPromise: Promise<void> | null = null;

async function loadLlm(): Promise<string> {
	if (llmId) return llmId;
	logger.info("qvac: loading completion model");
	const t0 = Date.now();
	llmId = await loadModel({
		modelSrc: QWEN3_1_7B_INST_Q4_SHARD,
		modelType: "llamacpp-completion",
		modelConfig: { ctx_size: LLM_CTX_SIZE },
	} as unknown as Parameters<typeof loadModel>[0]);
	logger.info(
		{ id: llmId, ms: Date.now() - t0 },
		"qvac: completion model ready",
	);
	return llmId;
}

async function loadEmbed(): Promise<string> {
	if (embedId) return embedId;
	logger.info("qvac: loading embedding model");
	const t0 = Date.now();
	embedId = await loadModel({
		modelSrc: EMBEDDINGGEMMA_300M_Q4_0,
		modelType: "llamacpp-embedding",
	} as unknown as Parameters<typeof loadModel>[0]);
	logger.info(
		{ id: embedId, ms: Date.now() - t0 },
		"qvac: embedding model ready",
	);
	return embedId;
}

/**
 * Local models drift from strict JSON. Strip code fences and extract the
 * first balanced {...} block before parsing.
 */
function parseJsonLoose(raw: string): unknown {
	const cleaned = raw.replace(/```(?:json)?/gi, "").trim();
	try {
		return JSON.parse(cleaned);
	} catch { }
	const start = cleaned.indexOf("{");
	if (start === -1) throw new Error("model output contained no JSON object");
	let depth = 0;
	for (let i = start; i < cleaned.length; i++) {
		const ch = cleaned[i];
		if (ch === "{") depth++;
		else if (ch === "}" && --depth === 0) {
			return JSON.parse(cleaned.slice(start, i + 1));
		}
	}
	throw new Error("model output had unbalanced braces");
}

const completionProvider: CompletionProvider = {
	async jsonCompletion(
		params: JsonCompletionParams,
	): Promise<JsonCompletionResult> {
		const id = await loadLlm();
		console.log([
			{ role: "system", content: `${params.system}\n\n${JSON_HINT}` },
			{ role: "user", content: params.user },
		])
		const run = completion({
			modelId: id,
			history: [
				{ role: "system", content: `${params.system}\n\n${JSON_HINT}` },
				{ role: "user", content: params.user },
			],
		} as unknown as Parameters<typeof completion>[0]);
		const final = await run.final;
		console.log('run', run);
		console.log('final', final)
		const text =
			(final as { text?: string }).text ??
			(final as { content?: string }).content ??
			(final as { contentText?: string }).contentText ??
			"";
		return {
			result: parseJsonLoose(text),
			usage: { prompt_tokens: 0, completion_tokens: 0 },
		};
	},
};

const embeddingProvider: EmbeddingProvider = {
	get dimensions() {
		return embedDimensions;
	},
	async embed(text: string): Promise<number[]> {
		const id = await loadEmbed();
		const result = (await embed({
			modelId: id,
			text,
		} as unknown as Parameters<typeof embed>[0])) as {
			embedding: number[] | number[][];
		};
		const vec = Array.isArray(result.embedding[0])
			? (result.embedding as number[][])[0]
			: (result.embedding as number[]);
		if (!vec || !Array.isArray(vec)) {
			throw new Error("qvac embed returned no vector");
		}
		if (embedDimensions === 0) embedDimensions = vec.length;
		// L2-normalize so dot product == cosine similarity (matches OpenAI behavior).
		let sumSq = 0;
		for (const x of vec) sumSq += x * x;
		const norm = Math.sqrt(sumSq) || 1;
		return vec.map((x) => x / norm);
	},
};

export const localProvider: AiProvider = {
	mode: "local",
	completion: completionProvider,
	embedding: embeddingProvider,
	async init(): Promise<void> {
		if (!initPromise) {
			initPromise = (async () => {
				await loadLlm();
				await loadEmbed();
				// Warm dimensions so matcher can read them before the first real request.
				const probe = await embeddingProvider.embed("warmup");
				logger.info(
					{ dims: probe.length },
					"qvac: local provider ready",
				);
			})().catch((err) => {
				initPromise = null;
				throw err;
			});
		}
		await initPromise;
	},
};
