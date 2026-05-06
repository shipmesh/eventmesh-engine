// DefiLlama /protocols response — only the fields we use
export interface DefiLlamaProtocol {
	id: string;
	name: string;
	slug: string;
	symbol: string | null;
	category: string | null;
	chain: string | null;
	chains: string[] | null;
	tvl: number | null;
	change_1h: number | null;
	change_1d: number | null;
	change_7d: number | null;
}

export interface CachedProtocol {
	slug: string;
	name: string;
	category: string | null;
}
