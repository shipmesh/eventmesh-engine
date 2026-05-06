import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { env } from "../../../config/env";
import { logger } from "../../../lib/logger";
import { enqueueEvent } from "../../../queue/event-queue";
import type { BaseConnector, CanonicalEvent } from "../../types";
import { fetchScoreboardByLeague, SUPPORTED_LEAGUES } from "./api";
import { gamesCache } from "./cache";
import type { EspnScoreboardEvent } from "./types";

const POLL_INTERVAL_MS = env.SOCCER_DRY_RUN_FILE ? 1_000 : 60_000; // 1 minute live
const SEEN_IDS_CAP = 5000;

interface DryRunSnapshot {
	timestamp: string;
	leagues: Array<{
		leagueSlug: string;
		events: EspnScoreboardEvent[];
	}>;
}

function loadDryRunSnapshots(filePath: string): DryRunSnapshot[] {
	const abs = resolve(filePath);
	const raw = readFileSync(abs, "utf-8");
	return JSON.parse(raw) as DryRunSnapshot[];
}

interface PriorState {
	homeScore: number;
	awayScore: number;
	statusDesc: string;
	state: string;
}

function parseScore(s: string | undefined | null): number {
	if (!s) return 0;
	const n = Number.parseInt(s, 10);
	return Number.isFinite(n) ? n : 0;
}

function isHalftime(desc: string): boolean {
	return desc.toLowerCase() === "halftime";
}

function isFinal(state: string, desc: string): boolean {
	if (state === "post") return true;
	const d = desc.toLowerCase();
	return d === "full time" || d === "ft" || d === "aet" || d === "final";
}

export class SoccerConnector implements BaseConnector {
	private seenIds = new Set<string>();
	private timer: ReturnType<typeof setInterval> | null = null;
	private prior = new Map<string, PriorState>();

	private dryRunSnapshots: DryRunSnapshot[] | null = null;
	private dryRunIndex = 0;

	start(): void {
		if (env.SOCCER_DRY_RUN_FILE) {
			this.dryRunSnapshots = loadDryRunSnapshots(env.SOCCER_DRY_RUN_FILE);
			logger.info(
				{
					file: env.SOCCER_DRY_RUN_FILE,
					snapshots: this.dryRunSnapshots.length,
				},
				"Soccer: dry-run mode — replaying recorded data",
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
		Array<{ leagueSlug: string; events: EspnScoreboardEvent[] }>
	> {
		const results = await Promise.all(
			SUPPORTED_LEAGUES.map(async (l) => ({
				leagueSlug: l.slug,
				events: await fetchScoreboardByLeague(l.slug),
			})),
		);
		return results;
	}

	private async poll(): Promise<void> {
		let perLeague: Array<{
			leagueSlug: string;
			events: EspnScoreboardEvent[];
		}>;

		if (this.dryRunSnapshots) {
			const snap = this.dryRunSnapshots[this.dryRunIndex]!;
			perLeague = snap.leagues;
			logger.info(
				{
					index: this.dryRunIndex,
					total: this.dryRunSnapshots.length,
					snapshotTs: snap.timestamp,
				},
				"Soccer: dry-run snapshot",
			);
			this.dryRunIndex = (this.dryRunIndex + 1) % this.dryRunSnapshots.length;
		} else {
			try {
				perLeague = await this.fetchAllLeagues();
			} catch (err) {
				logger.error({ err }, "Soccer: fetch error");
				return;
			}
		}

		// Update games cache (flatten across leagues)
		const flat: Array<{ event: EspnScoreboardEvent; leagueSlug: string }> = [];
		for (const { leagueSlug, events } of perLeague) {
			for (const event of events) flat.push({ event, leagueSlug });
		}
		gamesCache.update(flat);

		const totalGames = flat.length;
		logger.info({ totalGames }, "Soccer: polled games");

		for (const { event, leagueSlug } of flat) {
			const events = this.normalizeGame(event, leagueSlug);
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
						"Failed to enqueue soccer event",
					);
				});
			}
		}
	}

	private normalizeGame(
		event: EspnScoreboardEvent,
		leagueSlug: string,
	): CanonicalEvent[] {
		const comp = event.competitions[0];
		if (!comp) return [];
		const home = comp.competitors.find((c) => c.homeAway === "home");
		const away = comp.competitors.find((c) => c.homeAway === "away");
		if (!home || !away) return [];

		const homeScore = parseScore(home.score);
		const awayScore = parseScore(away.score);
		const statusDesc = comp.status.type.description;
		const state = comp.status.type.state;

		const prev = this.prior.get(event.id);
		this.prior.set(event.id, { homeScore, awayScore, statusDesc, state });

		// Only consider games that are live or just transitioned in/out of live.
		// `pre` games never emit unless transitioning to `in` (game_start).
		const isLive = state === "in";
		const justStarted = prev?.state === "pre" && state === "in";
		const justEnded = prev && prev.state !== "post" && state === "post";
		const halftimeNow =
			isHalftime(statusDesc) && (!prev || !isHalftime(prev.statusDesc));
		const goalScored =
			isLive &&
			prev !== undefined &&
			(homeScore > prev.homeScore || awayScore > prev.awayScore);
		const stateChanged = !prev || prev.statusDesc !== statusDesc;

		if (state === "pre" && !justStarted) return [];
		if (state === "post" && !justEnded && prev?.state === "post") return [];

		const outputs: CanonicalEvent[] = [];

		const baseFields = (
			homeGoalDelta: number,
			awayGoalDelta: number,
		): Record<string, unknown> => ({
			homeTeamId: home.team.id,
			awayTeamId: away.team.id,
			homeTeamName: home.team.displayName,
			awayTeamName: away.team.displayName,
			homeScore,
			awayScore,
			homeGoalDelta,
			awayGoalDelta,
			status: statusDesc,
			state,
			scoreDiff: Math.abs(homeScore - awayScore),
			totalGoals: homeScore + awayScore,
			homeDeficit: awayScore - homeScore,
			awayDeficit: homeScore - awayScore,
			league: leagueSlug,
		});

		const baseMeta = {
			teamIds: [home.team.id, away.team.id],
			homeTeamId: home.team.id,
			awayTeamId: away.team.id,
			league: leagueSlug,
		};

		const idPrefix = this.dryRunSnapshots ? `dryrun-${this.dryRunIndex}-` : "";
		const text = `${home.team.displayName} ${homeScore}, ${away.team.displayName} ${awayScore} — ${statusDesc}`;
		const timestamp = new Date().toISOString();

		const push = (
			type: string,
			suffix: string,
			homeGoalDelta = 0,
			awayGoalDelta = 0,
		) => {
			outputs.push({
				id: `${idPrefix}soccer-${event.id}-${suffix}`,
				connectorId: "soccer",
				type,
				timestamp,
				meta: baseMeta,
				text,
				fields: baseFields(homeGoalDelta, awayGoalDelta),
			});
		};

		if (justStarted) {
			push("game_start", `start-${homeScore}-${awayScore}`);
		}
		if (goalScored) {
			const homeDelta = Math.max(0, homeScore - (prev?.homeScore ?? 0));
			const awayDelta = Math.max(0, awayScore - (prev?.awayScore ?? 0));
			push("goal", `goal-${homeScore}-${awayScore}`, homeDelta, awayDelta);
		}
		if (halftimeNow) {
			push("halftime", `halftime-${homeScore}-${awayScore}`);
		}
		if (justEnded) {
			push("game_end", `end-${homeScore}-${awayScore}`);
		}
		// Generic score_update: emit on any meaningful update during a live game.
		if (isLive && (goalScored || stateChanged)) {
			push("score_update", `update-${statusDesc}-${homeScore}-${awayScore}`);
		}

		return outputs;
	}
}
