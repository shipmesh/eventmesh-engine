import { describe, it, expect } from "bun:test";
import {
	isBlacklisted,
	validateNetwork,
	isSolanaNetwork,
	resolveSplToken,
} from "../registry";

describe("Alchemy Registry", () => {
	describe("isBlacklisted", () => {
		it("blocks USDT on ETH mainnet", () => {
			expect(isBlacklisted("0xdac17f958d2ee523a2206206994597c13d831ec7")).toBe(
				true,
			);
		});

		it("blocks USDC on ETH mainnet", () => {
			expect(isBlacklisted("0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48")).toBe(
				true,
			);
		});

		it("blocks Uniswap V2 Router", () => {
			expect(isBlacklisted("0x7a250d5630b4cf539739df2c5dacb4c659f2488d")).toBe(
				true,
			);
		});

		it("is case-insensitive", () => {
			expect(isBlacklisted("0xDAC17F958D2EE523A2206206994597C13D831EC7")).toBe(
				true,
			);
		});

		it("allows non-blacklisted addresses", () => {
			expect(isBlacklisted("0xd8da6bf26964af9d7eed9e03e53415d37aa96045")).toBe(
				false,
			);
		});

		it("blocks USDC on Base", () => {
			expect(isBlacklisted("0x833589fcd6edb6e08f4c7c32d4f71b54bda02913")).toBe(
				true,
			);
		});

		it("blocks Solana USDC mint (exact case)", () => {
			expect(
				isBlacklisted(
					"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
					"SOLANA_MAINNET",
				),
			).toBe(true);
		});

		it("blocks Solana USDT mint", () => {
			expect(
				isBlacklisted(
					"Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
					"SOLANA_MAINNET",
				),
			).toBe(true);
		});

		it("blocks Jupiter aggregator on Solana", () => {
			expect(
				isBlacklisted(
					"JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
					"SOLANA_MAINNET",
				),
			).toBe(true);
		});

		it("allows non-blacklisted Solana addresses", () => {
			expect(
				isBlacklisted(
					"HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH",
					"SOLANA_MAINNET",
				),
			).toBe(false);
		});
	});

	describe("validateNetwork", () => {
		it("accepts supported networks", () => {
			expect(validateNetwork("ETH_MAINNET")).toBe(true);
			expect(validateNetwork("ARB_MAINNET")).toBe(true);
			expect(validateNetwork("BASE_MAINNET")).toBe(true);
			expect(validateNetwork("OPT_MAINNET")).toBe(true);
			expect(validateNetwork("MATIC_MAINNET")).toBe(true);
		});

		it("accepts testnets", () => {
			expect(validateNetwork("ETH_SEPOLIA")).toBe(true);
			expect(validateNetwork("BASE_SEPOLIA")).toBe(true);
		});

		it("accepts Solana mainnet", () => {
			expect(validateNetwork("SOLANA_MAINNET")).toBe(true);
		});

		it("rejects unsupported networks", () => {
			expect(validateNetwork("BTC_MAINNET")).toBe(false);
			expect(validateNetwork("")).toBe(false);
			expect(validateNetwork("eth_mainnet")).toBe(false);
		});
	});

	describe("isSolanaNetwork", () => {
		it("returns true for SOLANA_MAINNET", () => {
			expect(isSolanaNetwork("SOLANA_MAINNET")).toBe(true);
		});

		it("returns false for EVM networks", () => {
			expect(isSolanaNetwork("ETH_MAINNET")).toBe(false);
			expect(isSolanaNetwork("BASE_MAINNET")).toBe(false);
		});
	});

	describe("resolveSplToken", () => {
		it("resolves known USDC mint", () => {
			const result = resolveSplToken(
				"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
			);
			expect(result.symbol).toBe("USDC");
			expect(result.decimals).toBe(6);
		});

		it("resolves known BONK mint", () => {
			const result = resolveSplToken(
				"DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
			);
			expect(result.symbol).toBe("BONK");
			expect(result.decimals).toBe(5);
		});

		it("returns abbreviated mint for unknown tokens", () => {
			const result = resolveSplToken(
				"AAAA1111BBBB2222CCCC3333DDDD4444EEEE5555FFFF",
			);
			expect(result.symbol).toBe("AAAA...FFFF");
			expect(result.decimals).toBe(0);
		});
	});
});
