// ESPN site API response types for basketball
// Endpoint: https://site.api.espn.com/apis/site/v2/sports/basketball/{league}/scoreboard
// Endpoint: https://site.api.espn.com/apis/site/v2/sports/basketball/{league}/teams

export interface EspnTeamRef {
	id: string;
	displayName: string;
	shortDisplayName?: string;
	name?: string;
	abbreviation?: string;
	logo?: string;
}

export interface EspnCompetitor {
	id: string;
	homeAway: "home" | "away";
	score: string;
	team: EspnTeamRef;
}

export interface EspnStatusType {
	id: string;
	state: "pre" | "in" | "post";
	completed: boolean;
	description: string;
	detail: string;
	shortDetail: string;
	name?: string;
}

export interface EspnStatus {
	clock: number;
	displayClock: string;
	period: number;
	type: EspnStatusType;
}

export interface EspnCompetition {
	id: string;
	date: string;
	status: EspnStatus;
	competitors: EspnCompetitor[];
}

export interface EspnScoreboardEvent {
	id: string;
	uid: string;
	date: string;
	name: string;
	shortName: string;
	competitions: EspnCompetition[];
	status?: EspnStatus;
}

export interface EspnScoreboardResponse {
	events: EspnScoreboardEvent[];
}

export interface EspnTeamsListEntry {
	team: EspnTeamRef & { isActive?: boolean };
}

export interface EspnTeamsResponse {
	sports: Array<{
		leagues: Array<{
			teams: EspnTeamsListEntry[];
		}>;
	}>;
}
