import type { ConnectorDefinition } from "../../types";
export {
	AlchemyConnector,
	alchemyLifecycleHooks,
	syncAlchemySigningKeys,
} from "./connector";
export {
	normalizeAddressActivity,
	normalizeNftActivity,
	normalizeSolanaAddressActivity,
} from "./normalizer";
export { connectorPrompt } from "./prompt";
import { AlchemyConnector, alchemyLifecycleHooks } from "./connector";
import { connectorPrompt } from "./prompt";

export const alchemyConnectorDefinition = {
	id: "alchemy",
	factory: () => new AlchemyConnector(),
	hooks: alchemyLifecycleHooks,
	prompt: connectorPrompt,
	config: {
		id: "alchemy",
		name: "Alchemy Webhooks",
		type: "webhook",
		capabilities: [
			"onchain-events",
			"wallet-monitoring",
			"token-transfers",
			"nft-transfers",
			"evm-multichain",
		],
		schema: {
			fromAddress: "string",
			toAddress: "string",
			value: "number",
			asset: "string",
			category: "string",
			contractAddress: "string",
			hash: "string",
			blockNum: "string",
		},
		filterParams: ["network", "webhook_type"],
		eventTypes: ["address_activity", "nft_activity"],
		status: "active",
	},
} satisfies ConnectorDefinition;
