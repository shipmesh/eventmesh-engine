import { HTTPException } from "hono/http-exception";
import type { ConnectorValidator } from "../../types";
import type { SolDefiEventType } from "./types";

const VALID_EVENT_TYPES: SolDefiEventType[] = [
	"swap",
	"liquidity_add",
	"liquidity_remove",
];

/** Base58 character set (Bitcoin alphabet) */
const BASE58_REGEX =
	/^[123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz]+$/;

function isValidBase58(value: string): boolean {
	return BASE58_REGEX.test(value) && value.length >= 32 && value.length <= 44;
}

export const solDefiValidator: ConnectorValidator = {
	async validateFilter(filter: Record<string, unknown>): Promise<void> {
		const { baseToken, quoteToken, eventTypes } = filter;

		// baseToken is required and must be valid base58
		if (typeof baseToken !== "string" || !isValidBase58(baseToken)) {
			throw new HTTPException(422, {
				message: `Invalid baseToken: "${baseToken}" — must be a valid base58 Solana token mint address`,
			});
		}

		// quoteToken is required and must be valid base58
		if (typeof quoteToken !== "string" || !isValidBase58(quoteToken)) {
			throw new HTTPException(422, {
				message: `Invalid quoteToken: "${quoteToken}" — must be a valid base58 Solana token mint address`,
			});
		}

		// baseToken and quoteToken must be different
		if (baseToken === quoteToken) {
			throw new HTTPException(422, {
				message:
					"baseToken and quoteToken must be different token mint addresses",
			});
		}

		// Validate eventTypes if provided
		if (eventTypes !== undefined) {
			if (!Array.isArray(eventTypes)) {
				throw new HTTPException(422, {
					message: "eventTypes must be an array",
				});
			}

			for (const et of eventTypes) {
				if (!VALID_EVENT_TYPES.includes(et as SolDefiEventType)) {
					throw new HTTPException(422, {
						message: `Invalid event type: "${et}" — must be one of: ${VALID_EVENT_TYPES.join(", ")}`,
					});
				}
			}
		}
	},
};
