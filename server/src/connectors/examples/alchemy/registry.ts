/** Static data and validation for the Alchemy connector. */

/** High-volume contracts that must never be watched (per-chain). */
const BLACKLISTED_BY_NETWORK: Record<string, Set<string>> = {
	ETH_MAINNET: new Set([
		"0xdac17f958d2ee523a2206206994597c13d831ec7", // USDT
		"0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", // USDC
		"0x7a250d5630b4cf539739df2c5dacb4c659f2488d", // Uniswap V2 Router
		"0xe592427a0aece92de3edee1f18e0157c05861564", // Uniswap V3 Router
		"0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45", // Uniswap Universal Router
	]),
	BASE_MAINNET: new Set([
		"0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", // USDC on Base
	]),
	ARB_MAINNET: new Set([
		"0xaf88d065e77c8cc2239327c5edb3a432268e5831", // USDC on Arbitrum
		"0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", // USDT on Arbitrum
	]),
	SOLANA_MAINNET: new Set([
		"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
		"Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
		"So11111111111111111111111111111111111111112", // Wrapped SOL mint
		"JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", // Jupiter aggregator
	]),
};

/** All addresses across all chains (lowercase for EVM, exact for Solana). */
const ALL_BLACKLISTED_LOWER = new Set(
	Object.entries(BLACKLISTED_BY_NETWORK)
		.filter(([network]) => !isSolanaNetwork(network))
		.flatMap(([, s]) => [...s]),
);

const ALL_BLACKLISTED_EXACT = new Set(
	Object.entries(BLACKLISTED_BY_NETWORK)
		.filter(([network]) => isSolanaNetwork(network))
		.flatMap(([, s]) => [...s]),
);

export function isBlacklisted(address: string, network?: string): boolean {
	if (network && isSolanaNetwork(network)) {
		return ALL_BLACKLISTED_EXACT.has(address);
	}
	return ALL_BLACKLISTED_LOWER.has(address.toLowerCase());
}

export function isSolanaNetwork(network: string): boolean {
	return network === "SOLANA_MAINNET";
}

export const SUPPORTED_NETWORKS = [
	"ETH_MAINNET",
	"ETH_SEPOLIA",
	"ARB_MAINNET",
	"ARB_SEPOLIA",
	"BASE_MAINNET",
	"BASE_SEPOLIA",
	"OPT_MAINNET",
	"OPT_SEPOLIA",
	"MATIC_MAINNET",
	"MATIC_AMOY",
	"ZKSYNC_MAINNET",
	"ZKSYNC_SEPOLIA",
	"SOLANA_MAINNET",
] as const;

export type AlchemyNetwork = (typeof SUPPORTED_NETWORKS)[number];

export function validateNetwork(network: string): network is AlchemyNetwork {
	return (SUPPORTED_NETWORKS as readonly string[]).includes(network);
}

/** Well-known token contract addresses per network (for compiler hints). */
export const KNOWN_TOKENS: Record<string, Record<string, string>> = {
	ETH_MAINNET: {
		WETH: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
		DAI: "0x6b175474e89094c44da98b954eedeac495271d0f",
		LINK: "0x514910771af9ca656af840dff83e8264ecf986ca",
		UNI: "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984",
		AAVE: "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9",
	},
	BASE_MAINNET: {
		WETH: "0x4200000000000000000000000000000000000006",
	},
	ARB_MAINNET: {
		WETH: "0x82af49447d8a07e3bd95bd0d56f35241523fbab1",
		ARB: "0x912ce59144191c1204e64559fe8253a0e49e6548",
	},
};

/** Well-known SPL token mints on Solana with symbol and decimals. */
export const SOLANA_KNOWN_TOKENS: Record<
	string,
	{ symbol: string; decimals: number }
> = {
	EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: {
		symbol: "USDC",
		decimals: 6,
	},
	Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: {
		symbol: "USDT",
		decimals: 6,
	},
	So11111111111111111111111111111111111111112: {
		symbol: "WSOL",
		decimals: 9,
	},
	mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: {
		symbol: "mSOL",
		decimals: 9,
	},
	"7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj": {
		symbol: "stSOL",
		decimals: 9,
	},
	DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: {
		symbol: "BONK",
		decimals: 5,
	},
	JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: {
		symbol: "JUP",
		decimals: 6,
	},
	EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: {
		symbol: "WIF",
		decimals: 6,
	},
	"7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs": {
		symbol: "WETH",
		decimals: 8,
	},
	HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: {
		symbol: "PYTH",
		decimals: 6,
	},
};

export function resolveSplToken(mint: string): {
	symbol: string;
	decimals: number;
} {
	const known = SOLANA_KNOWN_TOKENS[mint];
	if (known) return known;
	return {
		symbol: `${mint.slice(0, 4)}...${mint.slice(-4)}`,
		decimals: 0,
	};
}
