import type { ConnectorDefinition } from "../types";
export { DefiLlamaConnector } from "./connector";
export { connectorPrompt } from "./prompt";
export { defillamaNormalizer } from "./normalizer";
export { defillamaValidator } from "./validator";
export { protocolsCache } from "./cache";
import { DefiLlamaConnector } from "./connector";
import { defillamaNormalizer } from "./normalizer";
import { connectorPrompt } from "./prompt";
import { defillamaValidator } from "./validator";

export const defillamaConnectorDefinition = {
	id: "defillama",
	factory: () => new DefiLlamaConnector(),
	normalizer: defillamaNormalizer,
	prompt: connectorPrompt,
	validator: defillamaValidator,
	config: {
		id: "defillama",
		name: "DefiLlama",
		type: "polling",
		capabilities: [
			"defi-tvl",
			"protocol-tracking",
			"tvl-thresholds",
			"tvl-percentage-moves",
			"defi",
		],
		schema: {
			protocol: "string",
			protocolName: "string",
			category: "string",
			chain: "string",
			tvl: "number",
			change1h: "number",
			change1d: "number",
			change7d: "number",
			change1hAbs: "number",
			change1dAbs: "number",
			change7dAbs: "number",
		},
		filterParams: ["protocol"],
		eventTypes: ["tvl_update"],
		status: "active",
	},
} satisfies ConnectorDefinition;
