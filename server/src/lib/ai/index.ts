import { env } from "../../config/env";
import { localProvider } from "./local";
import { openRouterProvider } from "./openrouter";
import type { AiProvider } from "./types";

export type { AiProvider, TokenUsage } from "./types";

export const aiProvider: AiProvider = env.IS_LOCAL
	? localProvider
	: openRouterProvider;
