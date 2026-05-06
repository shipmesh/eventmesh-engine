import { aiProvider } from "./ai";

export function embedText(text: string): Promise<number[]> {
	return aiProvider.embedding.embed(text);
}

export function cosineSimilarity(a: number[], b: number[]): number {
	let dot = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i]! * b[i]!;
	}
	return dot;
}
