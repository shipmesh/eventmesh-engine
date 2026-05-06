import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { env } from "../../../config/env";
import { logger } from "../../../lib/logger";
import { enqueueEvent } from "../../../queue/event-queue";
import type { BaseConnector, CanonicalEvent } from "../../types";
import { fetchScoreboardByLeague, SUPPORTED_LEAGUES } from "./api";
import { athletesCache, matchesCache } from "./cache";
import type {
	EspnTennisCompetition,
	EspnTennisCompetitor,
	EspnTennisEvent,
} from "./types";

const POLL_INTERVAL_MS = env.TENNIS_DRY_RUN_FILE ? 1_000 : 60_000;
const SEEN_IDS_CAP = 5000;

interface DryRunSnapshot {
	timestamp: string;
	leagues: Array<{
		leagueSlug: string;
		events: EspnTennisEvent[];
	}>;
}

function loadDryRunSnapshots(filePath: string): DryRunSnapshot[] {
	const abs = resolve(filePath);
	const raw = readFileSync(abs, "utf-8");
	return JSON.parse(raw) as DryRunSnapshot[];
}

interface PriorState {
	homeSetsWon: number;
	awaySetsWon: number;
	homeGamesInSet: number;
	awayGamesInSet: number;
	state: string;
	statusDesc: string;
}

function countSetsWon(competitor: EspnTennisCompetitor): number {
	if (!competitor.linescores) return 0;
	return competitor.linescores.reduce(
		(acc, ls) => acc + (ls.winner ? 1 : 0),
		0,
	);
}

function gamesInCurrentSet(competitor: EspnTennisCompetitor): number {
	if (!competitor.linescores || competitor.linescores.length === 0) return 0;
	const last = competitor.linescores[competitor.linescores.length - 1];
	return last?.value ?? 0;
}

function singlesGroupingFor(leagueSlug: string): string {
	const league = SUPPORTED_LEAGUES.find((l) => l.slug === leagueSlug);
	return league?.singlesGroupingSlug ?? "mens-singles";
}

interface FlatMatch {
	competition: EspnTennisCompetition;
	tournament: string;
	leagueSlug: string;
}

function flattenSinglesMatches(
	entries: Array<{ leagueSlug: string; events: EspnTennisEvent[] }>,
): FlatMatch[] {
	const out: FlatMatch[] = [];
	for (const { leagueSlug, events } of entries) {
		const groupingSlug = singlesGroupingFor(leagueSlug);
		for (const event of events) {
			for (const grouping of event.groupings) {
				if (grouping.grouping.slug !== groupingSlug) continue;
				for (const competition of grouping.competitions) {
					out.push({ competition, tournament: event.name, leagueSlug });
				}
			}
		}
	}
	return out;
}

export class TennisConnector implements BaseConnector {
	private seenIds = new Set<string>();
	private timer: ReturnType<typeof setInterval> | null = null;
	private prior = new Map<string, PriorState>();

	private dryRunSnapshots: DryRunSnapshot[] | null = null;
	private dryRunIndex = 0;

	start(): void {
		if (env.TENNIS_DRY_RUN_FILE) {
			this.dryRunSnapshots = loadDryRunSnapshots(env.TENNIS_DRY_RUN_FILE);
			logger.info(
				{
					file: env.TENNIS_DRY_RUN_FILE,
					snapshots: this.dryRunSnapshots.length,
				},
				"Tennis: dry-run mode — replaying recorded data",
			);
		}
		this.poll();
		this.timer = setInterval(() => this.poll(), POLL_INTERVAL_MS);
	}

	stop(): void {
		if (this.timer) {
			clearInterval(this.timer);
			this.timer = null;
		}
	}

	private async fetchAllLeagues(): Promise<
		Array<{ leagueSlug: string; events: EspnTennisEvent[] }>
	> {
		return Promise.all(
			SUPPORTED_LEAGUES.map(async (l) => ({
				leagueSlug: l.slug,
				events: await fetchScoreboardByLeague(l.slug),
			})),
		);
	}

	private async poll(): Promise<void> {
		let perLeague: Array<{ leagueSlug: string; events: EspnTennisEvent[] }>;

		if (this.dryRunSnapshots) {
			const snap = this.dryRunSnapshots[this.dryRunIndex]!;
			perLeague = snap.leagues;
			logger.info(
				{
					index: this.dryRunIndex,
					total: this.dryRunSnapshots.length,
					snapshotTs: snap.timestamp,
				},
				"Tennis: dry-run snapshot",
			);
			this.dryRunIndex = (this.dryRunIndex + 1) % this.dryRunSnapshots.length;
		} else {
			try {
				perLeague = await this.fetchAllLeagues();
			} catch (err) {
				logger.error({ err }, "Tennis: fetch error");
				return;
			}
		}

		athletesCache.updateFromEvents(
			perLeague.flatMap(({ leagueSlug, events }) =>
				events.map((event) => ({ event, leagueSlug })),
			),
		);

		const matches = flattenSinglesMatches(perLeague);

		matchesCache.update(
			matches
				.map(({ competition, tournament, leagueSlug }) => {
					const home = competition.competitors.find(
						(c) => c.homeAway === "home",
					);
					const away = competition.competitors.find(
						(c) => c.homeAway === "away",
					);
					if (!home || !away) return null;
					return {
						competitionId: competition.id,
						homePlayerId: home.id,
						awayPlayerId: away.id,
						tournament,
						leagueSlug,
						state: competition.status.type.state,
						status: competition.status.type.description,
					};
				})
				.filter((m): m is NonNullable<typeof m> => m !== null),
		);

		logger.info(
			{ totalMatches: matches.length, athletes: athletesCache.size() },
			"Tennis: polled scoreboard",
		);

		for (const match of matches) {
			const events = this.normalizeMatch(match);
			for (const ev of events) {
				if (this.seenIds.has(ev.id)) continue;
				if (this.seenIds.size >= SEEN_IDS_CAP) {
					const oldest = this.seenIds.values().next().value;
					if (oldest) this.seenIds.delete(oldest);
				}
				this.seenIds.add(ev.id);
				enqueueEvent(ev).catch((err) => {
					logger.error(
						{ err, eventId: ev.id },
						"Failed to enqueue tennis event",
					);
				});
			}
		}
	}

	private normalizeMatch(match: FlatMatch): CanonicalEvent[] {
		const { competition, tournament, leagueSlug } = match;
		const home = competition.competitors.find((c) => c.homeAway === "home");
		const away = competition.competitors.find((c) => c.homeAway === "away");
		if (!home || !away) return [];
		const homeAthlete = home.athlete;
		const awayAthlete = away.athlete;
		if (!homeAthlete || !awayAthlete) return [];

		const homeSetsWon = countSetsWon(home);
		const awaySetsWon = countSetsWon(away);
		const homeGamesInSet = gamesInCurrentSet(home);
		const awayGamesInSet = gamesInCurrentSet(away);
		const state = competition.status.type.state;
		const statusDesc = competition.status.type.description;
		const currentSet = competition.status.period ?? 0;

		const prev = this.prior.get(competition.id);
		this.prior.set(competition.id, {
			homeSetsWon,
			awaySetsWon,
			homeGamesInSet,
			awayGamesInSet,
			state,
			statusDesc,
		});

		const isLive = state === "in";
		const justStarted = prev?.state === "pre" && state === "in";
		const justEnded = prev && prev.state !== "post" && state === "post";
		const setWon =
			prev !== undefined &&
			(homeSetsWon > prev.homeSetsWon || awaySetsWon > prev.awaySetsWon);
		const gamesChanged =
			prev !== undefined &&
			(homeGamesInSet !== prev.homeGamesInSet ||
				awayGamesInSet !== prev.awayGamesInSet);

		// `pre` matches never emit unless transitioning to live (match_start).
		if (state === "pre" && !justStarted) return [];
		// Settled matches stop emitting after the post transition.
		if (state === "post" && !justEnded && prev?.state === "post") return [];

		const baseFields = (
			homeSetDelta: number,
			awaySetDelta: number,
		): Record<string, unknown> => ({
			homePlayerId: home.id,
			awayPlayerId: away.id,
			homePlayerName: homeAthlete.displayName,
			awayPlayerName: awayAthlete.displayName,
			homeSetsWon,
			awaySetsWon,
			homeGamesInSet,
			awayGamesInSet,
			currentSet,
			homeSetDelta,
			awaySetDelta,
			status: statusDesc,
			state,
			scoreDiff: Math.abs(homeSetsWon - awaySetsWon),
			homeDeficit: awaySetsWon - homeSetsWon,
			awayDeficit: homeSetsWon - awaySetsWon,
			tournament,
			league: leagueSlug,
		});

		const baseMeta = {
			playerIds: [home.id, away.id],
			homePlayerId: home.id,
			awayPlayerId: away.id,
			tournament,
			league: leagueSlug,
		};

		const idPrefix = this.dryRunSnapshots ? `dryrun-${this.dryRunIndex}-` : "";
		const text = `${homeAthlete.displayName} vs ${awayAthlete.displayName} — ${homeSetsWon}-${awaySetsWon} (${homeGamesInSet}-${awayGamesInSet}) — ${statusDesc}`;
		const timestamp = new Date().toISOString();

		const outputs: CanonicalEvent[] = [];
		const push = (
			type: string,
			suffix: string,
			homeSetDelta = 0,
			awaySetDelta = 0,
		) => {
			outputs.push({
				id: `${idPrefix}tennis-${competition.id}-${suffix}`,
				connectorId: "tennis",
				type,
				timestamp,
				meta: baseMeta,
				text,
				fields: baseFields(homeSetDelta, awaySetDelta),
			});
		};

		if (justStarted) {
			push("match_start", `start-${homeSetsWon}-${awaySetsWon}`);
		}
		if (setWon) {
			const homeDelta = Math.max(0, homeSetsWon - (prev?.homeSetsWon ?? 0));
			const awayDelta = Math.max(0, awaySetsWon - (prev?.awaySetsWon ?? 0));
			push(
				"set_won",
				`set-${homeSetsWon}-${awaySetsWon}`,
				homeDelta,
				awayDelta,
			);
		}
		if (justEnded) {
			push("match_end", `end-${homeSetsWon}-${awaySetsWon}`);
		}
		if (isLive && (setWon || gamesChanged || !prev)) {
			push(
				"score_update",
				`update-${homeSetsWon}-${awaySetsWon}-${homeGamesInSet}-${awayGamesInSet}`,
			);
		}

		return outputs;
	}
}
