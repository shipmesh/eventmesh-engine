import type {
	AccountDto,
	AccountStatsDto,
	ApiResponse,
	ConnectorDto,
	SubscriptionDto,
} from "shared";

export class ApiError extends Error {
	constructor(
		public status: number,
		message: string,
	) {
		super(message);
		this.name = "ApiError";
	}
}

type RequestHeaders = NonNullable<RequestInit["headers"]>;

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
	const res = await fetch(url, init);
	const body = (await res.json()) as ApiResponse<T>;
	if (!body.success) {
		throw new ApiError(res.status, body.message);
	}
	return body.data as T;
}

export type CreateSubscriptionParams = {
	intent: string;
	sensitivity?: string | number;
	limit?: number;
	webhook?: string;
	isActive?: boolean;
};

export function createApiClient(opts: { serverUrl: string; apiKey?: string }) {
	const { serverUrl, apiKey } = opts;

	const authHeaders: RequestHeaders = {
		"Content-Type": "application/json",
		...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
	};

	return {
		login(fingerprint: string, email?: string): Promise<AccountDto> {
			return request<AccountDto>(`${serverUrl}/auth/login`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					fingerprint,
					...(email ? { email } : {}),
				}),
			});
		},

		getAccount(): Promise<AccountStatsDto> {
			return request<AccountStatsDto>(`${serverUrl}/api/account`, {
				headers: authHeaders,
			});
		},

		listConnectors(): Promise<ConnectorDto[]> {
			return request<ConnectorDto[]>(`${serverUrl}/api/connectors`, {
				headers: authHeaders,
			});
		},

		createSubscription(
			params: CreateSubscriptionParams,
		): Promise<SubscriptionDto> {
			return request<SubscriptionDto>(`${serverUrl}/api/subscriptions`, {
				method: "POST",
				headers: authHeaders,
				body: JSON.stringify(params),
			});
		},

		listSubscriptions(): Promise<SubscriptionDto[]> {
			return request<SubscriptionDto[]>(`${serverUrl}/api/subscriptions`, {
				headers: authHeaders,
			});
		},

		getSubscription(id: string): Promise<SubscriptionDto> {
			return request<SubscriptionDto>(`${serverUrl}/api/subscriptions/${id}`, {
				headers: authHeaders,
			});
		},

		pauseSubscription(id: string): Promise<SubscriptionDto> {
			return request<SubscriptionDto>(
				`${serverUrl}/api/subscriptions/${id}/pause`,
				{
					method: "PATCH",
					headers: authHeaders,
				},
			);
		},

		resumeSubscription(id: string): Promise<SubscriptionDto> {
			return request<SubscriptionDto>(
				`${serverUrl}/api/subscriptions/${id}/resume`,
				{
					method: "PATCH",
					headers: authHeaders,
				},
			);
		},

		deleteSubscription(id: string): Promise<void> {
			return request<void>(`${serverUrl}/api/subscriptions/${id}`, {
				method: "DELETE",
				headers: authHeaders,
			});
		},
	};
}
