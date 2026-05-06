// ESPN site API response types for soccer
// Endpoint: https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/scoreboard
// Endpoint: https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/teams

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
	score: string; // numeric string
	team: EspnTeamRef;
}

export interface EspnStatusType {
	id: string;
	state: "pre" | "in" | "post";
	completed: boolean;
	description: string; // e.g. "Scheduled", "1st Half", "Halftime", "2nd Half", "Full Time"
	detail: string;
	shortDetail: string;
	name?: string;
}

export interface EspnStatus {
	clock: number;
	displayClock: string;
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

export interface EspnScoreboardLeague {
	id: string;
	name: string;
	abbreviation: string;
	slug: string;
}

export interface EspnScoreboardResponse {
	leagues: EspnScoreboardLeague[];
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
