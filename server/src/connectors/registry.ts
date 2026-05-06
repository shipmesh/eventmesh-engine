import {
	baseballConnectorDefinition,
	basketballConnectorDefinition,
	footballConnectorDefinition,
	hockeyConnectorDefinition,
	soccerConnectorDefinition,
	tennisConnectorDefinition,
} from "./sports";
import {
	kalshiConnectorDefinition,
	polymarketConnectorDefinition,
} from "./prediction-markets";
import { defillamaConnectorDefinition } from "./defillama";
import type {
	ConnectorDefinition,
	ConnectorEnvironment,
	ConnectorNormalizer,
	ConnectorPrompt,
	ConnectorValidator,
} from "./types";
import { weatherConnectorDefinition } from "./weather";

export const connectorRegistry: ConnectorDefinition[] = [
	polymarketConnectorDefinition,
	kalshiConnectorDefinition,
	defillamaConnectorDefinition,
	baseballConnectorDefinition,
	basketballConnectorDefinition,
	footballConnectorDefinition,
	hockeyConnectorDefinition,
	soccerConnectorDefinition,
	tennisConnectorDefinition,
	weatherConnectorDefinition,
];

export function getEnabledConnectorRegistry(env: ConnectorEnvironment) {
	return connectorRegistry.filter(
		(connector) => connector.enabledIf?.(env) ?? true,
	);
}

export function getConnectorRegistryById(env: ConnectorEnvironment) {
	return new Map(
		getEnabledConnectorRegistry(env).map((connector) => [
			connector.id,
			connector,
		]),
	);
}

export function getConnectorPrompts(env: ConnectorEnvironment) {
	const prompts: Record<string, ConnectorPrompt> = {};
	for (const connector of getEnabledConnectorRegistry(env)) {
		if (connector.prompt) {
			prompts[connector.id] = connector.prompt;
		}
	}
	return prompts;
}

export function getConnectorNormalizers(env: ConnectorEnvironment) {
	const normalizers: Record<string, ConnectorNormalizer> = {};
	for (const connector of getEnabledConnectorRegistry(env)) {
		if (connector.normalizer) {
			normalizers[connector.id] = connector.normalizer;
		}
	}
	return normalizers;
}

export function getConnectorValidators(env: ConnectorEnvironment) {
	const validators: Record<string, ConnectorValidator> = {};
	for (const connector of getEnabledConnectorRegistry(env)) {
		if (connector.validator) {
			validators[connector.id] = connector.validator;
		}
	}
	return validators;
}
