import type { ConnectorDefinition } from "../../types";
export {
	SolDefiConnector,
	solDefiConnector,
	solDefiLifecycleHooks,
} from "./connector";
export { connectorPrompt as solDefiPrompt } from "./prompt";
export { solDefiNormalizer } from "./normalizer";
export { solDefiValidator } from "./validator";
export {
	subscriptionRegistry,
	deriveSubscriptionKey,
} from "./pool-registry";
export type { TokenPairMeta } from "./pool-registry";
export type {
	SolDefiEventType,
	SolDefiDex,
	SolDefiFilter,
	SolDefiEnrichedFilter,
	SolDefiEventFields,
	TokenMeta,
	PoolInfo,
} from "./types";
import { solDefiConnector, solDefiLifecycleHooks } from "./connector";
import { solDefiNormalizer } from "./normalizer";
import { connectorPrompt as solDefiPrompt } from "./prompt";
import { solDefiValidator } from "./validator";

export const solDefiConnectorDefinition = {
	id: "sol-defi",
	factory: () => solDefiConnector,
	hooks: solDefiLifecycleHooks,
	normalizer: solDefiNormalizer,
	prompt: solDefiPrompt,
	validator: solDefiValidator,
	config: {
		id: "sol-defi",
		name: "Solana DeFi",
		type: "websocket",
		capabilities: ["realtime", "solana-dex", "swaps", "liquidity", "defi"],
		schema: {
			type: "string",
			side: "string",
			baseToken: "string",
			quoteToken: "string",
			baseAmount: "number",
			quoteAmount: "number",
			effectivePrice: "number",
			wallet: "string",
		},
		filterParams: ["baseToken", "quoteToken", "eventTypes"],
		eventTypes: ["swap", "liquidity_add", "liquidity_remove"],
		status: "active",
	},
} satisfies ConnectorDefinition;
