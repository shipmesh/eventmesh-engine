import { Hono } from "hono";
import { connectorService } from "./service";
import type { ApiResponse, ConnectorDto } from "shared";
import type { Connector } from "../../db/schema";

function toDto(connector: Connector): ConnectorDto {
	return {
		id: connector.id,
		name: connector.name,
		type: connector.type,
		capabilities: connector.capabilities,
		schema: connector.schema,
		filterParams: connector.filterParams,
		eventTypes: connector.eventTypes,
		status: connector.status,
		createdAt: connector.createdAt.toISOString(),
	};
}

export const connectorRoutes = new Hono().get("/", async (c) => {
	const list = await connectorService.list();
	return c.json<ApiResponse<ConnectorDto[]>>({
		success: true,
		message: "OK",
		data: list.map(toDto),
	});
});
