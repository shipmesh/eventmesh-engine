import { HTTPException } from "hono/http-exception";
import { logger } from "../../../lib/logger";
import type {
	CanonicalEvent,
	ConnectorNormalizer,
	ConnectorNormalizerResult,
} from "../../types";
import {
	athletesCache,
	normalizeTournamentQuery,
	resolveLeagueSlug,
} from "./cache";

const ABSTRACT_FIELD_MAP: Record<string, { home: string; away: string }> = {
	_playerSetsWon: { home: "homeSetsWon", away: "awaySetsWon" },
	_opponentSetsWon: { home: "awaySetsWon", away: "homeSetsWon" },
	_playerSetDeficit: { home: "homeDeficit", away: "awayDeficit" },
	_playerGamesInSet: { home: "homeGamesInSet", away: "awayGamesInSet" },
	_opponentGamesInSet: { home: "awayGamesInSet", away: "homeGamesInSet" },
	_playerSetDelta: { home: "homeSetDelta", away: "awaySetDelta" },
	_opponentSetDelta: { home: "awaySetDelta", away: "homeSetDelta" },
};

export const tennisNormalizer: ConnectorNormalizer = {
	async resolveFilter(
		filter: Record<string, unknown>,
	): Promise<ConnectorNormalizerResult> {
		const resolved: Record<string, unknown> = { ...filter };
		let matcherConfig: Record<string, unknown> | undefined;

		let preferredLeagueSlug: string | undefined;
		if (typeof filter.league === "string" && filter.league.length > 0) {
			const slug = resolveLeagueSlug(filter.league);
			if (!slug) {
				throw new HTTPException(422, {
					message: `Tennis league "${filter.league}" not supported. Supported: atp, wta`,
				});
			}
			resolved.league = slug;
			preferredLeagueSlug = slug;
		}

		if (typeof filter.tournament === "string" && filter.tournament.length > 0) {
			resolved.tournament = normalizeTournamentQuery(filter.tournament);
		}

		if (filter.player) {
			const query = filter.player as string;
			logger.info(
				{ query, preferredLeagueSlug },
				"Tennis: resolveFilter player",
			);

			const match = await athletesCache.resolve(query, preferredLeagueSlug);
			if (!match) {
				throw new HTTPException(422, {
					message: `Player "${query}" not found in active tennis scoreboard. Try a fuller name or wait until they're scheduled.`,
				});
			}
			delete resolved.player;
			resolved.playerIds = match.id;
			matcherConfig = { _playerId: match.id };
		}

		return { filter: resolved, matcherConfig };
	},

	preprocessMatcher(
		event: CanonicalEvent,
		matcherConfig: Record<string, unknown>,
	): Record<string, unknown> {
		const playerId = matcherConfig._playerId as string | undefined;
		if (!playerId || !event.fields) return matcherConfig;

		const isHome = event.fields.homePlayerId === playerId;

		const conditions = matcherConfig.conditions as
			| Record<string, unknown>[]
			| undefined;
		if (!conditions) return matcherConfig;

		const rewrittenConditions = conditions.map((cond) => {
			const rewritten: Record<string, unknown> = {};
			for (const [field, constraint] of Object.entries(cond)) {
				const mapping = ABSTRACT_FIELD_MAP[field];
				if (mapping) {
					const concreteField = isHome ? mapping.home : mapping.away;
					rewritten[concreteField] = constraint;
				} else {
					rewritten[field] = constraint;
				}
			}
			return rewritten;
		});

		return { ...matcherConfig, conditions: rewrittenConditions };
	},
};
