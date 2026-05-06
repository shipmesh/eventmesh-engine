import { HTTPException } from "hono/http-exception";
import { logger } from "../../../lib/logger";
import type {
	CanonicalEvent,
	ConnectorNormalizer,
	ConnectorNormalizerResult,
} from "../../types";
import { resolveLeagueSlug, teamsCache } from "./cache";

const ABSTRACT_FIELD_MAP: Record<string, { home: string; away: string }> = {
	_teamScore: { home: "homeScore", away: "awayScore" },
	_opponentScore: { home: "awayScore", away: "homeScore" },
	_teamDeficit: { home: "homeDeficit", away: "awayDeficit" },
	_teamGoalDelta: { home: "homeGoalDelta", away: "awayGoalDelta" },
	_opponentGoalDelta: { home: "awayGoalDelta", away: "homeGoalDelta" },
};

export const soccerNormalizer: ConnectorNormalizer = {
	async resolveFilter(
		filter: Record<string, unknown>,
	): Promise<ConnectorNormalizerResult> {
		const resolved: Record<string, unknown> = { ...filter };
		let matcherConfig: Record<string, unknown> | undefined;

		// Resolve league alias → slug
		let preferredLeagueSlug: string | undefined;
		if (typeof filter.league === "string" && filter.league.length > 0) {
			const slug = resolveLeagueSlug(filter.league);
			if (!slug) {
				throw new HTTPException(422, {
					message: `Soccer league "${filter.league}" not supported. Supported: fifa.world, uefa.champions, eng.1, esp.1, ita.1, fra.1, usa.1`,
				});
			}
			resolved.league = slug;
			preferredLeagueSlug = slug;
		}

		if (filter.team) {
			const teamName = filter.team as string;
			logger.info(
				{ teamName, preferredLeagueSlug },
				"Soccer: resolveFilter called",
			);

			const match = await teamsCache.resolve(teamName, preferredLeagueSlug);
			if (!match) {
				throw new HTTPException(422, {
					message: `Team "${teamName}" not found in supported soccer leagues`,
				});
			}
			delete resolved.team;
			resolved.teamIds = match.id;
			matcherConfig = { _teamId: match.id };
		}

		return { filter: resolved, matcherConfig };
	},

	preprocessMatcher(
		event: CanonicalEvent,
		matcherConfig: Record<string, unknown>,
	): Record<string, unknown> {
		const teamId = matcherConfig._teamId as string | undefined;
		if (!teamId || !event.fields) return matcherConfig;

		const isHome = event.fields.homeTeamId === teamId;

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
