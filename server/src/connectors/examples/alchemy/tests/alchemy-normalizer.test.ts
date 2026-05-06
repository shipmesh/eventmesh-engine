import { describe, it, expect } from "bun:test";
import {
	normalizeAddressActivity,
	normalizeNftActivity,
	normalizeSolanaAddressActivity,
} from "../normalizer";
import type { AlchemySolanaWebhookPayload } from "../normalizer";

describe("Alchemy Normalizer", () => {
	describe("normalizeAddressActivity", () => {
		it("converts ADDRESS_ACTIVITY payload to CanonicalEvent[]", () => {
			const payload = {
				webhookId: "wh_123",
				id: "evt_abc",
				type: "ADDRESS_ACTIVITY",
				event: {
					network: "ETH_MAINNET",
					activity: [
						{
							fromAddress: "0xAbC123000000000000000000000000000000dEaD",
							toAddress: "0xDEF456000000000000000000000000000000BEEF",
							value: 1.5,
							asset: "ETH",
							category: "external",
							rawContract: {
								address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
							},
							hash: "0xtxhash1",
							blockNum: "0x100",
							log: { logIndex: 0 },
						},
					],
				},
			};

			const events = normalizeAddressActivity(payload);

			expect(events).toHaveLength(1);
			const e = events[0]!;
			expect(e.connectorId).toBe("alchemy");
			expect(e.type).toBe("address_activity");
			expect(e.meta).toEqual({
				network: "ETH_MAINNET",
				webhook_type: "ADDRESS_ACTIVITY",
			});
			expect(e.fields!.fromAddress).toBe(
				"0xabc123000000000000000000000000000000dead",
			);
			expect(e.fields!.toAddress).toBe(
				"0xdef456000000000000000000000000000000beef",
			);
			expect(e.fields!.contractAddress).toBe(
				"0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
			);
			expect(e.fields!.value).toBe(1.5);
			expect(e.fields!.asset).toBe("ETH");
			expect(e.fields!.category).toBe("external");
			expect(e.fields!.hash).toBe("0xtxhash1");
		});

		it("generates unique dedup IDs per activity entry", () => {
			const payload = {
				webhookId: "wh_123",
				id: "evt_abc",
				type: "ADDRESS_ACTIVITY",
				event: {
					network: "ETH_MAINNET",
					activity: [
						{
							fromAddress: "0xaaa0000000000000000000000000000000000001",
							toAddress: "0xbbb0000000000000000000000000000000000002",
							value: 1,
							asset: "ETH",
							category: "external",
							hash: "0xtxhash1",
							blockNum: "0x100",
							log: { logIndex: 0 },
						},
						{
							fromAddress: "0xaaa0000000000000000000000000000000000001",
							toAddress: "0xccc0000000000000000000000000000000000003",
							value: 2,
							asset: "ETH",
							category: "external",
							hash: "0xtxhash1",
							blockNum: "0x100",
							log: { logIndex: 1 },
						},
					],
				},
			};

			const events = normalizeAddressActivity(payload);
			expect(events).toHaveLength(2);
			expect(events[0]!.id).not.toBe(events[1]!.id);
			expect(events[0]!.id).toBe("alchemy-ETH_MAINNET-0xtxhash1-0");
			expect(events[1]!.id).toBe("alchemy-ETH_MAINNET-0xtxhash1-1");
		});

		it("handles missing rawContract gracefully", () => {
			const payload = {
				webhookId: "wh_123",
				id: "evt_abc",
				type: "ADDRESS_ACTIVITY",
				event: {
					network: "ETH_MAINNET",
					activity: [
						{
							fromAddress: "0xaaa0000000000000000000000000000000000001",
							toAddress: "0xbbb0000000000000000000000000000000000002",
							value: 1,
							asset: "ETH",
							category: "external",
							hash: "0xtxhash1",
							blockNum: "0x100",
						},
					],
				},
			};

			const events = normalizeAddressActivity(payload);
			expect(events[0]!.fields!.contractAddress).toBeNull();
		});
	});

	describe("normalizeNftActivity", () => {
		it("converts NFT_ACTIVITY payload to CanonicalEvent[]", () => {
			const payload = {
				webhookId: "wh_456",
				id: "evt_nft",
				type: "NFT_ACTIVITY",
				event: {
					network: "ETH_MAINNET",
					activity: [
						{
							fromAddress: "0xAAA0000000000000000000000000000000000001",
							toAddress: "0xBBB0000000000000000000000000000000000002",
							contractAddress: "0xBC4CA0EdA7647A8aB7C2061c2E118A18a936f13D",
							erc721TokenId: "1234",
							category: "erc721",
							hash: "0xnfthash1",
							log: { logIndex: 5 },
						},
					],
				},
			};

			const events = normalizeNftActivity(payload);

			expect(events).toHaveLength(1);
			const e = events[0]!;
			expect(e.connectorId).toBe("alchemy");
			expect(e.type).toBe("nft_activity");
			expect(e.id).toBe("alchemy-nft-0xnfthash1-5");
			expect(e.fields!.fromAddress).toBe(
				"0xaaa0000000000000000000000000000000000001",
			);
			expect(e.fields!.toAddress).toBe(
				"0xbbb0000000000000000000000000000000000002",
			);
			expect(e.fields!.contractAddress).toBe(
				"0xbc4ca0eda7647a8ab7c2061c2e118a18a936f13d",
			);
			expect(e.fields!.tokenId).toBe("1234");
			expect(e.fields!.category).toBe("erc721");
		});

		it("handles ERC-1155 metadata", () => {
			const payload = {
				webhookId: "wh_456",
				id: "evt_nft2",
				type: "NFT_ACTIVITY",
				event: {
					network: "ETH_MAINNET",
					activity: [
						{
							fromAddress: "0xaaa0000000000000000000000000000000000001",
							toAddress: "0xbbb0000000000000000000000000000000000002",
							contractAddress: "0xccc0000000000000000000000000000000000003",
							erc1155Metadata: [{ tokenId: "42", value: "1" }],
							category: "erc1155",
							hash: "0xnfthash2",
							log: { logIndex: 0 },
						},
					],
				},
			};

			const events = normalizeNftActivity(payload);
			expect(events[0]!.fields!.tokenId).toBe("42");
			expect(events[0]!.fields!.category).toBe("erc1155");
		});
	});

	describe("normalizeSolanaAddressActivity", () => {
		it("handles self-transfer (fee-only) transaction", () => {
			const payload: AlchemySolanaWebhookPayload = {
				webhookId: "wh_test",
				id: "whevt_test1",
				type: "ADDRESS_ACTIVITY",
				event: {
					transaction: [
						{
							signature:
								"2mXpHeUXKRqtDEpcaXzJBsofVDo2bTHsqcomq64CZosprGkuyBt8tTpq3L9kG5J7CZyzZGc2ajq1y7r1yWJQdfk8",
							transaction: [
								{
									signatures: [
										"2mXpHeUXKRqtDEpcaXzJBsofVDo2bTHsqcomq64CZosprGkuyBt8tTpq3L9kG5J7CZyzZGc2ajq1y7r1yWJQdfk8",
									],
									message: [
										{
											account_keys: [
												"EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW",
												"11111111111111111111111111111111",
												"ComputeBudget111111111111111111111111111111",
											],
											recent_blockhash:
												"3gkdWTCQ17cU6cYEFzqAZSTbFseZoxdKortdnvkAcecC",
										},
									],
								},
							],
							meta: [
								{
									fee: 80000,
									pre_balances: [3345585523, 1, 1],
									post_balances: [3345505523, 1, 1],
								},
							],
							index: 1228,
							is_vote: false,
						},
					],
					slot: 411373757,
					network: "SOLANA_MAINNET",
				},
			};

			const events = normalizeSolanaAddressActivity(payload);
			expect(events).toHaveLength(1);

			const e = events[0]!;
			expect(e.type).toBe("address_activity");
			expect(e.fields!.category).toBe("fee");
			expect(e.fields!.asset).toBe("SOL");
			expect(e.fields!.fromAddress).toBe(
				"EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW",
			);
			expect(e.fields!.toAddress).toBe(
				"EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW",
			);
			expect(e.fields!.value).toBe(0.00008);
			expect(e.fields!.contractAddress).toBeNull();
			expect(e.meta.network).toBe("SOLANA_MAINNET");
		});

		it("handles USDC transfer with sender and receiver", () => {
			const payload: AlchemySolanaWebhookPayload = {
				webhookId: "wh_test",
				id: "whevt_test3",
				type: "ADDRESS_ACTIVITY",
				event: {
					transaction: [
						{
							signature:
								"2QQKGfNQ2cjfuUpwHaVLNWoTZY6xkbRrhBgGawgYc6KvV5ihMT3zjcKvzBWD4GNRau4SAKkJ1uR6dGg4H9ADstMg",
							transaction: [
								{
									signatures: [
										"2QQKGfNQ2cjfuUpwHaVLNWoTZY6xkbRrhBgGawgYc6KvV5ihMT3zjcKvzBWD4GNRau4SAKkJ1uR6dGg4H9ADstMg",
									],
									message: [
										{
											account_keys: [
												"EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW",
												"CoQsm8jXH3g7RkP4UioiB126oMnS4vFDbmVhFdPpYGcM",
												"CRdYSLBd99wyLxqotdHPQnvHz4ebSWbMqSczanBS3R79",
												"11111111111111111111111111111111",
												"ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
												"ComputeBudget111111111111111111111111111111",
												"Cyin9Eq1nYjEr6W4TcSmtrqLbBADffgJbS6S2vYQuS17",
												"DeJBGdMFa1uynnnKiwrVioatTuHmNLpyFKnmB5kaFdzQ",
												"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
												"SysvarRent111111111111111111111111111111111",
												"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
											],
											recent_blockhash:
												"DLu53A5CmV9nXPW3YafYeorw3j2ZF4xsUVWATmEV91hf",
										},
									],
								},
							],
							meta: [
								{
									fee: 80000,
									pre_balances: [
										3245418968, 2039280, 0, 1, 3318581056, 1, 0, 1141440,
										494662652065, 1009200, 5597652284,
									],
									post_balances: [
										3243299688, 2039280, 2039280, 1, 3318581056, 1, 0, 1141440,
										494662652065, 1009200, 5597652284,
									],
									pre_token_balances: [
										{
											mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
											owner: "EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW",
											account_index: 1,
											ui_token_amount: {
												decimals: 6,
												amount: "8129740",
												ui_amount: 8.12974,
												ui_amount_string: "8.12974",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
									],
									post_token_balances: [
										{
											mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
											owner: "EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW",
											account_index: 1,
											ui_token_amount: {
												decimals: 6,
												amount: "8129640",
												ui_amount: 8.12964,
												ui_amount_string: "8.12964",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
										{
											mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
											owner: "Cyin9Eq1nYjEr6W4TcSmtrqLbBADffgJbS6S2vYQuS17",
											account_index: 2,
											ui_token_amount: {
												decimals: 6,
												amount: "100",
												ui_amount: 0.0001,
												ui_amount_string: "0.0001",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
									],
								},
							],
							index: 54,
							is_vote: false,
						},
					],
					slot: 411374596,
					network: "SOLANA_MAINNET",
				},
			};

			const events = normalizeSolanaAddressActivity(payload);

			// Should have SOL events + USDC SPL event
			const splEvents = events.filter((e) => e.fields!.category === "spl");
			expect(splEvents.length).toBeGreaterThanOrEqual(1);

			// Find the USDC transfer event (sender → receiver paired)
			const usdcTransfer = splEvents.find(
				(e) =>
					e.fields!.asset === "USDC" &&
					e.fields!.fromAddress ===
						"EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW",
			);
			expect(usdcTransfer).toBeDefined();
			expect(usdcTransfer!.fields!.toAddress).toBe(
				"Cyin9Eq1nYjEr6W4TcSmtrqLbBADffgJbS6S2vYQuS17",
			);
			expect(usdcTransfer!.fields!.value).toBe(0.0001);
			expect(usdcTransfer!.fields!.contractAddress).toBe(
				"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
			);
		});

		it("handles swap transaction with multiple asset changes", () => {
			const payload: AlchemySolanaWebhookPayload = {
				webhookId: "wh_test",
				id: "whevt_test2",
				type: "ADDRESS_ACTIVITY",
				event: {
					transaction: [
						{
							signature:
								"6q3faGkN4pyjc9ymSa6Ry98zatobG8Jgc7HYvkk6B5KVnhxZtFtrYJpG8c5WqvkeREPSZrDijC9JjsE9KwCXQPr",
							transaction: [
								{
									signatures: [
										"6q3faGkN4pyjc9ymSa6Ry98zatobG8Jgc7HYvkk6B5KVnhxZtFtrYJpG8c5WqvkeREPSZrDijC9JjsE9KwCXQPr",
									],
									message: [
										{
											account_keys: [
												"EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW",
												"6HRgJMRmjaj2svP9GpRbUU5TPzLAHnBW3sHgYVbirWYE",
												"BuqEDKUwyAotZuK37V4JYEykZVKY8qo1zKbpfU9gkJMo",
												"Cc8VB3Kmu429cSuJa2LuoHPaaweUtCgKEJhchRfTRdXB",
												"CoQsm8jXH3g7RkP4UioiB126oMnS4vFDbmVhFdPpYGcM",
												"G4CD7aqqZZ6QKCNHrc1MPdS9Aw8BWmQ5ZkDd54W6mAEG",
												"J8gt2jBUi6DW6gdUdm1fkP9oGN4xXwPdQbCZkkN78R3Z",
												"11111111111111111111111111111111",
												"ComputeBudget111111111111111111111111111111",
												"JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
												"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
												"jitonobundLe1111111111111111111111111111123",
												"6LXutJvKUw8Q5ue2gCgKHQdAN4suWW8awzFVC6XCguFx",
												"ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
												"D8cy77BBepLMngZx6ZukaTff5hCt1HrWyKk3Hnd9oitf",
												"J56q6nX15WHRLJcsGB6s1bjaiywrn8DqLLvLccz61cYx",
											],
											recent_blockhash:
												"95gHtFRZDpoMtFcgWs1Fed2q97ooZRqGrSQkkDb6egpJ",
										},
									],
								},
							],
							meta: [
								{
									fee: 80001,
									pre_balances: [
										3345505523, 925997990, 2039280, 0, 2039280, 2246510,
										2043283, 1, 1, 6184956907, 5597652284, 416828235,
										6165018762, 3318581056, 6711052, 0, 2399342318406, 2230284,
										15343964, 1477949838303, 0, 1141440, 1303600, 5005611892,
										494662652065,
									],
									post_balances: [
										3245418968, 926004544, 2039280, 0, 2039280, 2246510,
										2043283, 1, 1, 6184956907, 5597652284, 416828235,
										6165018762, 3318581056, 6711052, 0, 2399442318406, 2230284,
										15343964, 1477949838303, 0, 1141440, 1303600, 5005611892,
										494662652065,
									],
									pre_token_balances: [
										{
											mint: "So11111111111111111111111111111111111111112",
											owner: "6LXutJvKUw8Q5ue2gCgKHQdAN4suWW8awzFVC6XCguFx",
											account_index: 2,
											ui_token_amount: {
												decimals: 9,
												amount: "0",
												ui_amount: 0.0,
												ui_amount_string: "0",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
										{
											mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
											owner: "EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW",
											account_index: 4,
											ui_token_amount: {
												decimals: 6,
												amount: "0",
												ui_amount: 0.0,
												ui_amount_string: "0",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
										{
											mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
											owner: "6LXutJvKUw8Q5ue2gCgKHQdAN4suWW8awzFVC6XCguFx",
											account_index: 5,
											ui_token_amount: {
												decimals: 6,
												amount: "0",
												ui_amount: 0.0,
												ui_amount_string: "0",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
										{
											mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
											owner: "9yj3zvLS3fDMqi1F8zhkaWfq8TZpZWHe6cz1Sgt7djXf",
											account_index: 6,
											ui_token_amount: {
												decimals: 6,
												amount: "1940943459",
												ui_amount: 1940.943459,
												ui_amount_string: "1940.943459",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
										{
											mint: "So11111111111111111111111111111111111111112",
											owner: "GMCJvYGf5Ex2ARiMquaBDqU6iKM8uiEQkB8jCnoNfHpC",
											account_index: 16,
											ui_token_amount: {
												decimals: 9,
												amount: "2399340045014",
												ui_amount: 2399.340045014,
												ui_amount_string: "2399.340045014",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
										{
											mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
											owner: "GMCJvYGf5Ex2ARiMquaBDqU6iKM8uiEQkB8jCnoNfHpC",
											account_index: 17,
											ui_token_amount: {
												decimals: 6,
												amount: "397311831196",
												ui_amount: 397311.831196,
												ui_amount_string: "397311.831196",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
									],
									post_token_balances: [
										{
											mint: "So11111111111111111111111111111111111111112",
											owner: "6LXutJvKUw8Q5ue2gCgKHQdAN4suWW8awzFVC6XCguFx",
											account_index: 2,
											ui_token_amount: {
												decimals: 9,
												amount: "0",
												ui_amount: 0.0,
												ui_amount_string: "0",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
										{
											mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
											owner: "EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW",
											account_index: 4,
											ui_token_amount: {
												decimals: 6,
												amount: "8129740",
												ui_amount: 8.12974,
												ui_amount_string: "8.12974",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
										{
											mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
											owner: "6LXutJvKUw8Q5ue2gCgKHQdAN4suWW8awzFVC6XCguFx",
											account_index: 5,
											ui_token_amount: {
												decimals: 6,
												amount: "0",
												ui_amount: 0.0,
												ui_amount_string: "0",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
										{
											mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
											owner: "9yj3zvLS3fDMqi1F8zhkaWfq8TZpZWHe6cz1Sgt7djXf",
											account_index: 6,
											ui_token_amount: {
												decimals: 6,
												amount: "1941013154",
												ui_amount: 1941.013154,
												ui_amount_string: "1941.013154",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
										{
											mint: "So11111111111111111111111111111111111111112",
											owner: "GMCJvYGf5Ex2ARiMquaBDqU6iKM8uiEQkB8jCnoNfHpC",
											account_index: 16,
											ui_token_amount: {
												decimals: 9,
												amount: "2399440045014",
												ui_amount: 2399.440045014,
												ui_amount_string: "2399.440045014",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
										{
											mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
											owner: "GMCJvYGf5Ex2ARiMquaBDqU6iKM8uiEQkB8jCnoNfHpC",
											account_index: 17,
											ui_token_amount: {
												decimals: 6,
												amount: "397303631761",
												ui_amount: 397303.631761,
												ui_amount_string: "397303.631761",
											},
											program_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
										},
									],
									loaded_writable_addresses: [
										"8ncU5YW1CQwvr4gs7buH57bW58e86TDau4STrCJBuz8z",
										"EunHLeqeJKvxnCPQSytnBP63HJVk2fbHceiKKpngyAo8",
										"GMCJvYGf5Ex2ARiMquaBDqU6iKM8uiEQkB8jCnoNfHpC",
									],
									loaded_readonly_addresses: [
										"So11111111111111111111111111111111111111112",
										"Sysvar1nstructions1111111111111111111111111",
										"goonuddtQRrWqqn5nFyczVKaie28f3kDkHWkHtURSLE",
										"7yecFG22heommABQ5svcbQLK1Ua4ZrJsHPiktZ17jfm3",
										"BNrK9LpEn65QA4TyBLVSMdngW3XHj3xLfFPwGdCBv8wV",
										"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
									],
								},
							],
							index: 631,
							is_vote: false,
						},
					],
					slot: 411374103,
					network: "SOLANA_MAINNET",
				},
			};

			const events = normalizeSolanaAddressActivity(payload);
			expect(events.length).toBeGreaterThan(0);

			// Should have native SOL events
			const solEvents = events.filter((e) => e.fields!.asset === "SOL");
			expect(solEvents.length).toBeGreaterThan(0);

			// Should have USDC SPL events (the watched address received USDC)
			const usdcEvents = events.filter((e) => e.fields!.asset === "USDC");
			expect(usdcEvents.length).toBeGreaterThan(0);

			// Verify the watched address received USDC
			const usdcReceive = usdcEvents.find(
				(e) =>
					e.fields!.toAddress ===
						"EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW" ||
					e.fields!.fromAddress === "multiple",
			);
			expect(usdcReceive).toBeDefined();
			expect(usdcReceive!.fields!.contractAddress).toBe(
				"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
			);

			// All events should have the tx signature as hash
			for (const e of events) {
				expect(e.fields!.hash).toBe(
					"6q3faGkN4pyjc9ymSa6Ry98zatobG8Jgc7HYvkk6B5KVnhxZtFtrYJpG8c5WqvkeREPSZrDijC9JjsE9KwCXQPr",
				);
			}
		});

		it("preserves case-sensitive Solana addresses", () => {
			const payload: AlchemySolanaWebhookPayload = {
				webhookId: "wh_test",
				id: "whevt_case",
				type: "ADDRESS_ACTIVITY",
				event: {
					transaction: [
						{
							signature: "txCaseTest123",
							transaction: [
								{
									signatures: ["txCaseTest123"],
									message: [
										{
											account_keys: [
												"EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW",
												"HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH",
											],
											recent_blockhash: "test",
										},
									],
								},
							],
							meta: [
								{
									fee: 5000,
									pre_balances: [2000000000, 1000000000],
									post_balances: [999995000, 2000000000],
								},
							],
							index: 0,
							is_vote: false,
						},
					],
					slot: 100,
					network: "SOLANA_MAINNET",
				},
			};

			const events = normalizeSolanaAddressActivity(payload);
			const solEvent = events.find((e) => e.fields!.asset === "SOL");
			expect(solEvent).toBeDefined();
			// Addresses should NOT be lowercased
			expect(solEvent!.fields!.fromAddress).toBe(
				"EyxAXT3Um95qs2fChqdDkmmcQuULwkMRNH17jEXWzJYW",
			);
			expect(solEvent!.fields!.toAddress).toBe(
				"HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH",
			);
		});

		it("generates unique event IDs with sol prefix", () => {
			const payload: AlchemySolanaWebhookPayload = {
				webhookId: "wh_test",
				id: "whevt_ids",
				type: "ADDRESS_ACTIVITY",
				event: {
					transaction: [
						{
							signature: "txIdTest",
							transaction: [
								{
									signatures: ["txIdTest"],
									message: [
										{
											account_keys: ["Addr1", "Addr2"],
											recent_blockhash: "test",
										},
									],
								},
							],
							meta: [
								{
									fee: 5000,
									pre_balances: [2000000000, 1000000000],
									post_balances: [999995000, 2000000000],
								},
							],
							index: 0,
							is_vote: false,
						},
					],
					slot: 100,
					network: "SOLANA_MAINNET",
				},
			};

			const events = normalizeSolanaAddressActivity(payload);
			expect(events.length).toBeGreaterThan(0);
			expect(events[0]!.id).toMatch(/^alchemy-sol-SOLANA_MAINNET-txIdTest-/);
		});
	});
});
