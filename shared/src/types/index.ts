export type ApiResponse<T = unknown> = {
	message: string;
	success: boolean;
	data?: T;
};

export type PaginatedResponse<T> = ApiResponse<{
	items: T[];
	total: number;
	page: number;
	limit: number;
}>;

export type AccountDto = {
	id: string;
	apiKey: string;
	createdAt: string;
};

export type ConnectorDto = {
	id: string;
	name: string;
	type: string;
	capabilities: string[];
	schema: Record<string, string>;
	filterParams: string[];
	eventTypes: string[] | null;
	status: string;
	createdAt: string;
};

export type TagDto = {
	id: string;
	parent: string | null;
	label: string;
};

export type SubscriptionDto = {
	id: string;
	rawIntent: string;
	connectors: Array<{ connector_id: string; filter: Record<string, unknown> }>;
	matcher: { type: string; config: Record<string, unknown> };
	tags: string[];
	sensitivity: number | null;
	limit: number | null;
	deliveryCount: number;
	deliveryMethod: string;
	deliveryEndpoint: string | null;
	status: string;
	createdAt: string;
};

export type AccountStatsDto = {
	id: string;
	totalDeliveries: number;
	activeSubs: number;
	createdAt: string;
};

export type WsEventMessage = {
	op: "event";
	subscription_id: string;
	content: string;
	sources: Array<{ connector_id: string; [key: string]: unknown }>;
	match_type: "semantic" | "structured" | "state_change";
	similarity: number | null;
	deliveries_remaining: number | null;
};

export type WsBatchEventMessage = {
	op: "events";
	items: WsEventMessage[];
	deliveries_remaining: number | null;
};
