import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { env } from "../../../config/env";
import { logger } from "../../../lib/logger";
import { enqueueEvent } from "../../../queue/event-queue";
import type { BaseConnector, CanonicalEvent } from "../../types";
import { fetchScoreboardByLeague, SUPPORTED_LEAGUES } from "./api";
import { gamesCache } from "./cache";
import type { EspnScoreboardEvent } from "./types";

const POLL_INTERVAL_MS = env.FOOTBALL_DRY_RUN_FILE ? 1_000 : 60_000;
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
	period: number;
}

function parseScore(s: string | undefined | null): number {
	if (!s) return 0;
	const n = Number.parseInt(s, 10);
	return Number.isFinite(n) ? n : 0;
}

function isHalftime(desc: string): boolean {
	return desc.toLowerCase() === "halftime";
}

export class FootballConnector implements BaseConnector {
	private seenIds = new Set<string>();
	private timer: ReturnType<typeof setInterval> | null = null;
	private prior = new Map<string, PriorState>();

	private dryRunSnapshots: DryRunSnapshot[] | null = null;
	private dryRunIndex = 0;

	start(): void {
		if (env.FOOTBALL_DRY_RUN_FILE) {
			this.dryRunSnapshots = loadDryRunSnapshots(env.FOOTBALL_DRY_RUN_FILE);
			logger.info(
				{
					file: env.FOOTBALL_DRY_RUN_FILE,
					snapshots: this.dryRunSnapshots.length,
				},
				"Football: dry-run mode — replaying recorded data",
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
		return Promise.all(
			SUPPORTED_LEAGUES.map(async (l) => ({
				leagueSlug: l.slug,
				events: await fetchScoreboardByLeague(l.slug),
			})),
		);
	}

	private async poll(): Promise<void> {
		let perLeague: Array<{
			leagueSlug: string;
			events: EspnScoreboardEvent[];
		}>;

		if (this.dryRunSnapshots) {
			const snap = this.dryRunSnapshots[this.dryRunIndex]!;
			perLeague = snap.leagues;
			this.dryRunIndex = (this.dryRunIndex + 1) % this.dryRunSnapshots.length;
		} else {
			try {
				perLeague = await this.fetchAllLeagues();
			} catch (err) {
				logger.error({ err }, "Football: fetch error");
				return;
			}
		}

		const flat: Array<{ event: EspnScoreboardEvent; leagueSlug: string }> = [];
		for (const { leagueSlug, events } of perLeague) {
			for (const event of events) flat.push({ event, leagueSlug });
		}
		gamesCache.update(flat);

		logger.info({ totalGames: flat.length }, "Football: polled games");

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
						"Failed to enqueue football event",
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
		const period = comp.status.period ?? 0;

		const prev = this.prior.get(event.id);
		this.prior.set(event.id, {
			homeScore,
			awayScore,
			statusDesc,
			state,
			period,
		});

		const isLive = state === "in";
		const justStarted = prev?.state === "pre" && state === "in";
		const justEnded = prev && prev.state !== "post" && state === "post";
		const halftimeNow =
			isHalftime(statusDesc) && (!prev || !isHalftime(prev.statusDesc));
		const quarterChanged =
			prev !== undefined && prev.period !== period && period > prev.period;
		const scoreChanged =
			isLive &&
			prev !== undefined &&
			(homeScore > prev.homeScore || awayScore > prev.awayScore);
		const stateChanged = !prev || prev.statusDesc !== statusDesc;

		if (state === "pre" && !justStarted) return [];
		if (state === "post" && !justEnded && prev?.state === "post") return [];

		const homeScoreDelta = scoreChanged
			? Math.max(0, homeScore - (prev?.homeScore ?? 0))
			: 0;
		const awayScoreDelta = scoreChanged
			? Math.max(0, awayScore - (prev?.awayScore ?? 0))
			: 0;

		const baseFields: Record<string, unknown> = {
			homeTeamId: home.team.id,
			awayTeamId: away.team.id,
			homeTeamName: home.team.displayName,
			awayTeamName: away.team.displayName,
			homeScore,
			awayScore,
			homeScoreDelta,
			awayScoreDelta,
			status: statusDesc,
			state,
			period,
			scoreDiff: Math.abs(homeScore - awayScore),
			totalPoints: homeScore + awayScore,
			homeDeficit: awayScore - homeScore,
			awayDeficit: homeScore - awayScore,
			league: leagueSlug,
		};

		const baseMeta = {
			teamIds: [home.team.id, away.team.id],
			homeTeamId: home.team.id,
			awayTeamId: away.team.id,
			league: leagueSlug,
		};

		const idPrefix = this.dryRunSnapshots ? `dryrun-${this.dryRunIndex}-` : "";
		const text = `${home.team.displayName} ${homeScore}, ${away.team.displayName} ${awayScore} — ${statusDesc}`;
		const timestamp = new Date().toISOString();

		const outputs: CanonicalEvent[] = [];
		const push = (type: string, suffix: string) => {
			outputs.push({
				id: `${idPrefix}football-${event.id}-${suffix}`,
				connectorId: "football",
				type,
				timestamp,
				meta: baseMeta,
				text,
				fields: baseFields,
			});
		};

		if (justStarted) push("game_start", `start-${homeScore}-${awayScore}`);
		if (scoreChanged) push("score_change", `score-${homeScore}-${awayScore}`);
		if (halftimeNow) push("halftime", `halftime-${homeScore}-${awayScore}`);
		if (quarterChanged && isLive)
			push("quarter_end", `q${prev?.period ?? 0}-end`);
		if (justEnded) push("game_end", `end-${homeScore}-${awayScore}`);
		if (isLive && (scoreChanged || stateChanged)) {
			push("score_update", `update-${statusDesc}-${homeScore}-${awayScore}`);
		}

		return outputs;
	}
}
