/** Converts Alchemy webhook payloads into CanonicalEvent[]. */

import type { CanonicalEvent } from "../../types";
import { resolveSplToken } from "./registry";

interface AlchemyActivity {
	fromAddress: string;
	toAddress: string;
	value: number;
	asset: string;
	category: string;
	rawContract?: { address?: string; decimal?: number };
	hash: string;
	blockNum: string;
	log?: { logIndex: number };
	erc721TokenId?: string;
	erc1155Metadata?: Array<{ tokenId: string; value: string }>;
}

interface AlchemyWebhookPayload {
	webhookId: string;
	id: string;
	type: string;
	event: {
		network: string;
		activity: AlchemyActivity[];
	};
}

interface AlchemyNftWebhookPayload {
	webhookId: string;
	id: string;
	type: string;
	event: {
		network: string;
		activity: AlchemyNftActivity[];
	};
}

interface AlchemyNftActivity {
	fromAddress: string;
	toAddress: string;
	contractAddress: string;
	erc721TokenId?: string;
	erc1155Metadata?: Array<{ tokenId: string; value: string }>;
	category: string;
	hash: string;
	log: { logIndex: number };
}

export function normalizeAddressActivity(
	payload: AlchemyWebhookPayload,
): CanonicalEvent[] {
	const { network, activity } = payload.event;
	const events: CanonicalEvent[] = [];

	for (const a of activity) {
		const from = a.fromAddress.toLowerCase();
		const to = a.toAddress.toLowerCase();
		const contractAddress = a.rawContract?.address?.toLowerCase() ?? null;
		const logIndex = a.log?.logIndex ?? 0;

		events.push({
			id: `alchemy-${network}-${a.hash}-${logIndex}`,
			connectorId: "alchemy",
			type: "address_activity",
			timestamp: new Date().toISOString(),
			meta: { network, webhook_type: "ADDRESS_ACTIVITY" },
			text: `${from} → ${to}: ${a.value} ${a.asset} on ${network}`,
			fields: {
				fromAddress: from,
				toAddress: to,
				value: Number(a.value),
				asset: a.asset,
				category: a.category,
				contractAddress,
				hash: a.hash,
				blockNum: a.blockNum,
			},
		});
	}

	return events;
}

/* ── Solana payload types ─────────────────────────────────────────────── */

interface SolanaTokenBalance {
	mint: string;
	owner: string;
	account_index: number;
	ui_token_amount: {
		amount: string;
		decimals: number;
		ui_amount: number | null;
		ui_amount_string: string;
	};
	program_id: string;
}

interface SolanaTransactionEntry {
	signature: string;
	transaction: Array<{
		signatures: string[];
		message: Array<{
			account_keys: string[];
			recent_blockhash: string;
		}>;
	}>;
	meta: Array<{
		fee: number;
		pre_balances: number[];
		post_balances: number[];
		pre_token_balances?: SolanaTokenBalance[];
		post_token_balances?: SolanaTokenBalance[];
		loaded_writable_addresses?: string[];
		loaded_readonly_addresses?: string[];
	}>;
	index: number;
	is_vote: boolean;
}

export interface AlchemySolanaWebhookPayload {
	webhookId: string;
	id: string;
	type: string;
	event: {
		transaction: SolanaTransactionEntry[];
		slot: number;
		network: string;
	};
}

export function normalizeSolanaAddressActivity(
	payload: AlchemySolanaWebhookPayload,
): CanonicalEvent[] {
	const { network } = payload.event;
	const allEvents: CanonicalEvent[] = [];

	for (const txEntry of payload.event.transaction) {
		const txHash = txEntry.signature;
		const msg = txEntry.transaction[0]?.message[0];
		const meta = txEntry.meta[0];
		if (!msg || !meta) continue;

		const accountKeys = [
			...msg.account_keys,
			...(meta.loaded_writable_addresses ?? []),
			...(meta.loaded_readonly_addresses ?? []),
		];

		const txEvents: CanonicalEvent[] = [];
		let eventIndex = 0;

		// ── SOL balance diffs ──
		const solSenders: Array<{ address: string; amount: number }> = [];
		const solReceivers: Array<{ address: string; amount: number }> = [];

		for (let i = 0; i < meta.pre_balances.length; i++) {
			const pre = meta.pre_balances[i] ?? 0;
			const post = meta.post_balances[i] ?? 0;
			const diff = post - pre;
			const adjustedDiff = i === 0 ? diff + meta.fee : diff;
			if (adjustedDiff === 0) continue;

			const address = accountKeys[i];
			if (!address) continue;

			if (adjustedDiff < 0) {
				solSenders.push({
					address,
					amount: Math.abs(adjustedDiff) / 1e9,
				});
			} else {
				solReceivers.push({ address, amount: adjustedDiff / 1e9 });
			}
		}

		if (solSenders.length === 1 && solReceivers.length === 1) {
			const sender = solSenders[0]!;
			const receiver = solReceivers[0]!;
			txEvents.push({
				id: `alchemy-sol-${network}-${txHash}-${eventIndex++}`,
				connectorId: "alchemy",
				type: "address_activity",
				timestamp: new Date().toISOString(),
				meta: { network, webhook_type: "ADDRESS_ACTIVITY" },
				text: `${sender.address} → ${receiver.address}: ${sender.amount} SOL on ${network}`,
				fields: {
					fromAddress: sender.address,
					toAddress: receiver.address,
					value: sender.amount,
					asset: "SOL",
					category: "native",
					contractAddress: null,
					hash: txHash,
					blockNum: null,
				},
			});
		} else {
			for (const sender of solSenders) {
				txEvents.push({
					id: `alchemy-sol-${network}-${txHash}-${eventIndex++}`,
					connectorId: "alchemy",
					type: "address_activity",
					timestamp: new Date().toISOString(),
					meta: { network, webhook_type: "ADDRESS_ACTIVITY" },
					text: `${sender.address} sent ${sender.amount} SOL on ${network}`,
					fields: {
						fromAddress: sender.address,
						toAddress: "multiple",
						value: sender.amount,
						asset: "SOL",
						category: "native",
						contractAddress: null,
						hash: txHash,
						blockNum: null,
					},
				});
			}
			for (const receiver of solReceivers) {
				txEvents.push({
					id: `alchemy-sol-${network}-${txHash}-${eventIndex++}`,
					connectorId: "alchemy",
					type: "address_activity",
					timestamp: new Date().toISOString(),
					meta: { network, webhook_type: "ADDRESS_ACTIVITY" },
					text: `${receiver.address} received ${receiver.amount} SOL on ${network}`,
					fields: {
						fromAddress: "multiple",
						toAddress: receiver.address,
						value: receiver.amount,
						asset: "SOL",
						category: "native",
						contractAddress: null,
						hash: txHash,
						blockNum: null,
					},
				});
			}
		}

		// ── SPL token balance diffs ──
		const preTokenMap = new Map<string, { amount: bigint; decimals: number }>();
		for (const tb of meta.pre_token_balances ?? []) {
			const key = `${tb.owner}:${tb.mint}`;
			preTokenMap.set(key, {
				amount: BigInt(tb.ui_token_amount.amount),
				decimals: tb.ui_token_amount.decimals,
			});
		}

		const tokenDiffs = new Map<
			string,
			{ owner: string; mint: string; diff: bigint; decimals: number }
		>();
		for (const tb of meta.post_token_balances ?? []) {
			const key = `${tb.owner}:${tb.mint}`;
			const pre = preTokenMap.get(key);
			const preAmount = pre?.amount ?? 0n;
			const postAmount = BigInt(tb.ui_token_amount.amount);
			const diff = postAmount - preAmount;
			if (diff !== 0n) {
				tokenDiffs.set(key, {
					owner: tb.owner,
					mint: tb.mint,
					diff,
					decimals: tb.ui_token_amount.decimals,
				});
			}
			preTokenMap.delete(key);
		}
		for (const [key, pre] of preTokenMap) {
			if (pre.amount !== 0n) {
				const colonIdx = key.indexOf(":");
				const owner = key.slice(0, colonIdx);
				const mint = key.slice(colonIdx + 1);
				tokenDiffs.set(key, {
					owner,
					mint,
					diff: -pre.amount,
					decimals: pre.decimals,
				});
			}
		}

		// Group diffs by mint to try pairing senders/receivers
		const byMint = new Map<
			string,
			Array<{ owner: string; diff: bigint; decimals: number }>
		>();
		for (const entry of tokenDiffs.values()) {
			const list = byMint.get(entry.mint) ?? [];
			list.push({
				owner: entry.owner,
				diff: entry.diff,
				decimals: entry.decimals,
			});
			byMint.set(entry.mint, list);
		}

		for (const [mint, entries] of byMint) {
			const { symbol } = resolveSplToken(mint);
			const senders = entries.filter((e) => e.diff < 0n);
			const receivers = entries.filter((e) => e.diff > 0n);

			if (senders.length === 1 && receivers.length === 1) {
				const s = senders[0]!;
				const r = receivers[0]!;
				const value = Number(r.diff) / 10 ** r.decimals;
				txEvents.push({
					id: `alchemy-sol-${network}-${txHash}-${eventIndex++}`,
					connectorId: "alchemy",
					type: "address_activity",
					timestamp: new Date().toISOString(),
					meta: { network, webhook_type: "ADDRESS_ACTIVITY" },
					text: `${s.owner} → ${r.owner}: ${value} ${symbol} on ${network}`,
					fields: {
						fromAddress: s.owner,
						toAddress: r.owner,
						value,
						asset: symbol,
						category: "spl",
						contractAddress: mint,
						hash: txHash,
						blockNum: null,
					},
				});
			} else {
				for (const entry of entries) {
					const absValue =
						Number(entry.diff < 0n ? -entry.diff : entry.diff) /
						10 ** entry.decimals;
					const isSend = entry.diff < 0n;
					txEvents.push({
						id: `alchemy-sol-${network}-${txHash}-${eventIndex++}`,
						connectorId: "alchemy",
						type: "address_activity",
						timestamp: new Date().toISOString(),
						meta: {
							network,
							webhook_type: "ADDRESS_ACTIVITY",
						},
						text: `${entry.owner} ${isSend ? "sent" : "received"} ${absValue} ${symbol} on ${network}`,
						fields: {
							fromAddress: isSend ? entry.owner : "multiple",
							toAddress: isSend ? "multiple" : entry.owner,
							value: absValue,
							asset: symbol,
							category: "spl",
							contractAddress: mint,
							hash: txHash,
							blockNum: null,
						},
					});
				}
			}
		}

		// ── Fee-only transaction ──
		if (txEvents.length === 0 && meta.fee > 0) {
			txEvents.push({
				id: `alchemy-sol-${network}-${txHash}-${eventIndex++}`,
				connectorId: "alchemy",
				type: "address_activity",
				timestamp: new Date().toISOString(),
				meta: { network, webhook_type: "ADDRESS_ACTIVITY" },
				text: `${accountKeys[0]} fee: ${meta.fee / 1e9} SOL on ${network}`,
				fields: {
					fromAddress: accountKeys[0],
					toAddress: accountKeys[0],
					value: meta.fee / 1e9,
					asset: "SOL",
					category: "fee",
					contractAddress: null,
					hash: txHash,
					blockNum: null,
				},
			});
		}

		allEvents.push(...txEvents);
	}

	return allEvents;
}

export function normalizeNftActivity(
	payload: AlchemyNftWebhookPayload,
): CanonicalEvent[] {
	const { network, activity } = payload.event;
	const events: CanonicalEvent[] = [];

	for (const a of activity) {
		const from = a.fromAddress.toLowerCase();
		const to = a.toAddress.toLowerCase();
		const contractAddress = a.contractAddress.toLowerCase();
		const tokenId = a.erc721TokenId ?? a.erc1155Metadata?.[0]?.tokenId ?? null;
		const category = a.erc721TokenId ? "erc721" : "erc1155";

		events.push({
			id: `alchemy-nft-${a.hash}-${a.log.logIndex}`,
			connectorId: "alchemy",
			type: "nft_activity",
			timestamp: new Date().toISOString(),
			meta: { network, webhook_type: "NFT_ACTIVITY" },
			text: `NFT ${category} transfer: ${from} → ${to} (${contractAddress}#${tokenId}) on ${network}`,
			fields: {
				fromAddress: from,
				toAddress: to,
				contractAddress,
				tokenId,
				category,
				hash: a.hash,
			},
		});
	}

	return events;
}
