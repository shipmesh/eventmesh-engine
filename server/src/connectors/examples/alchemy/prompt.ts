import { z } from "zod";
import type { ConnectorPrompt } from "../../types";

export const connectorPrompt: ConnectorPrompt = {
	description:
		"On-chain events — wallet monitoring, token transfers, NFT transfers. Supports Ethereum, Arbitrum, Base, Optimism, Polygon, zkSync, and Solana.",

	filterKeys: [
		{
			key: "network",
			type: "string",
			description:
				"Network. One of: ETH_MAINNET, ETH_SEPOLIA, ARB_MAINNET, ARB_SEPOLIA, BASE_MAINNET, BASE_SEPOLIA, OPT_MAINNET, OPT_SEPOLIA, MATIC_MAINNET, MATIC_AMOY, ZKSYNC_MAINNET, ZKSYNC_SEPOLIA, SOLANA_MAINNET",
			example: "ETH_MAINNET",
			required: true,
		},
		{
			key: "webhook_type",
			type: "string",
			description: 'Webhook type: "ADDRESS_ACTIVITY" or "NFT_ACTIVITY"',
			example: "ADDRESS_ACTIVITY",
			required: true,
		},
		{
			key: "_addresses",
			type: "string[]",
			description:
				"Array of addresses (for ADDRESS_ACTIVITY). EVM: lowercase hex (0x...). Solana: base58 EXACTLY as provided — NEVER lowercase Solana addresses.",
			example: '["0xd8da6bf26964af9d7eed9e03e53415d37aa96045"]',
		},
		{
			key: "_nft_filters",
			type: "object[]",
			description: "Array of {contract_address, token_id?} (for NFT_ACTIVITY)",
			example:
				'[{"contract_address": "0xbc4ca0eda7647a8ab7c2061c2e118a18a936f13d"}]',
		},
	],

	matcherGuidance: [
		{
			type: "structured",
			when: "Wallet monitoring, token transfers, address activity: use structured matcher with conditions on fromAddress/toAddress/contractAddress/value",
		},
		{
			type: "structured",
			when: "NFT transfers: use structured matcher with conditions on fromAddress/toAddress/contractAddress/tokenId",
		},
		{
			type: "structured",
			when: 'Tracking ALL transactions of a wallet (both incoming and outgoing): use $or to match fromAddress OR toAddress. Example: { "$or": [{ "fromAddress": { "$eq": "ADDR" } }, { "toAddress": { "$eq": "ADDR" } }] }',
		},
	],

	rules: [
		"No chain/network specified → REJECT (return {}).",
		"EVM addresses MUST be lowercase hex (0x...). CRITICAL: Solana addresses are base58 and CASE-SENSITIVE — you MUST preserve the original casing exactly. NEVER call toLowerCase() on Solana addresses. Copy them character-for-character from the user's input.",
		"ENS names (.eth) → REJECT (return {}).",
		"BLACKLISTED EVM addresses → REJECT: USDT (0xdac17f958d2ee523a2206206994597c13d831ec7), USDC (0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48), Uniswap routers.",
		"BLACKLISTED Solana addresses → REJECT: USDC (EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v), USDT (Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB), Wrapped SOL mint (So11111111111111111111111111111111111111112), Jupiter (JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN).",
		'Network mapping: "Ethereum"/"ETH"/"mainnet" → ETH_MAINNET, "Arbitrum"/"Arb" → ARB_MAINNET, "Base" → BASE_MAINNET, "Optimism"/"OP" → OPT_MAINNET, "Polygon"/"Matic" → MATIC_MAINNET, "zkSync" → ZKSYNC_MAINNET, "Solana"/"SOL" → SOLANA_MAINNET.',
		'Token matching: ALWAYS use "contractAddress" field, NEVER "asset" symbol. For Solana SPL tokens, contractAddress = the mint address.',
		'"value" is raw token amount (not USD). Native ETH: 1.0 = 1 ETH. Native SOL: 1.0 = 1 SOL.',
		"ALWAYS include address conditions in matcher — webhooks are pooled.",
		"Known token contracts (ETH_MAINNET): WETH 0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2, DAI 0x6b175474e89094c44da98b954eedeac495271d0f, LINK 0x514910771af9ca656af840dff83e8264ecf986ca, UNI 0x1f9840a85d5af5bf1d1762f925bdaddc4201f984.",
		"Known SPL token mints (SOLANA_MAINNET): USDC EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v, USDT Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB, BONK DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, JUP JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN.",
		"Structured matcher fields (address_activity): fromAddress, toAddress, value, asset (DO NOT match on this), category, contractAddress (USE THIS for tokens), hash, blockNum.",
		"Structured matcher fields (nft_activity): fromAddress, toAddress, contractAddress, tokenId, category, hash.",
		"Solana: webhook_type is always ADDRESS_ACTIVITY (no NFT_ACTIVITY support). For SPL token filtering, use contractAddress = mint address in matcher conditions.",
		"IMPORTANT: Blacklisted addresses are blocked as _addresses (wallet monitoring targets), NOT as contractAddress in matchers. Tracking USDC transfers to/from a specific wallet is fine — the wallet goes in _addresses, USDC mint goes in matcher contractAddress condition.",
		'When the intent is to track a wallet\'s activity (all transactions, transfers, etc.), use $or in matcher conditions to match BOTH fromAddress and toAddress. Format: { "$or": [{ "fromAddress": { "$eq": "ADDR" } }, { "toAddress": { "$eq": "ADDR" } }] }. Only use $or when the intent requires matching on multiple fields disjunctively — for single-direction monitoring (e.g. "notify when wallet X receives"), use a simple toAddress condition.',
	],

	examples: [
		{
			intent:
				"track 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045 transfers on Ethereum",
			output: {
				filter: {
					network: "ETH_MAINNET",
					webhook_type: "ADDRESS_ACTIVITY",
					_addresses: ["0xd8da6bf26964af9d7eed9e03e53415d37aa96045"],
				},
				matcher: {
					type: "structured",
					config: {
						conditions: [
							{
								$or: [
									{
										fromAddress: {
											$eq: "0xd8da6bf26964af9d7eed9e03e53415d37aa96045",
										},
									},
									{
										toAddress: {
											$eq: "0xd8da6bf26964af9d7eed9e03e53415d37aa96045",
										},
									},
								],
							},
						],
					},
				},
			},
		},
		{
			intent:
				"track HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH transfers on Solana",
			output: {
				filter: {
					network: "SOLANA_MAINNET",
					webhook_type: "ADDRESS_ACTIVITY",
					_addresses: ["HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH"],
				},
				matcher: {
					type: "structured",
					config: {
						conditions: [
							{
								$or: [
									{
										fromAddress: {
											$eq: "HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH",
										},
									},
									{
										toAddress: {
											$eq: "HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH",
										},
									},
								],
							},
						],
					},
				},
			},
		},
	],

	filterSchema: z
		.object({
			network: z.string().min(1),
			webhook_type: z.enum(["ADDRESS_ACTIVITY", "NFT_ACTIVITY"]),
			_addresses: z.array(z.string()).optional(),
			_nft_filters: z
				.array(
					z.object({
						contract_address: z.string(),
						token_id: z.string().optional(),
					}),
				)
				.optional(),
		})
		.refine(
			(data) => {
				if (data.webhook_type === "ADDRESS_ACTIVITY") {
					return data._addresses && data._addresses.length > 0;
				}
				if (data.webhook_type === "NFT_ACTIVITY") {
					return data._nft_filters && data._nft_filters.length > 0;
				}
				return true;
			},
			{
				message:
					"ADDRESS_ACTIVITY requires _addresses, NFT_ACTIVITY requires _nft_filters",
			},
		),
};
