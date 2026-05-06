// ESPN site API response types for tennis (ATP / WTA tours).
// Endpoint: https://site.api.espn.com/apis/site/v2/sports/tennis/{atp|wta}/scoreboard
//
// Tennis differs from team sports: competitors carry an `athlete` object instead
// of a `team`, and the top-level `events[]` represent tournaments — the actual
// matches are nested under `groupings[].competitions[]`.

export interface EspnAthleteRef {
	guid?: string;
	displayName: string;
	shortName?: string;
	fullName?: string;
	flag?: {
		href?: string;
		alt?: string;
	};
}

export interface EspnLineScore {
	value: number;
	winner?: boolean;
}

export interface EspnTennisCompetitor {
	id: string;
	homeAway: "home" | "away";
	type: "athlete";
	order?: number;
	winner?: boolean;
	linescores?: EspnLineScore[];
	athlete?: EspnAthleteRef;
}

export interface EspnTennisStatusType {
	id: string;
	name?: string;
	state: "pre" | "in" | "post";
	completed: boolean;
	description: string;
	detail: string;
	shortDetail: string;
}

export interface EspnTennisStatus {
	period?: number;
	type: EspnTennisStatusType;
}

export interface EspnTennisRound {
	id?: string;
	displayName?: string;
}

export interface EspnTennisCompetition {
	id: string;
	date: string;
	startDate?: string;
	status: EspnTennisStatus;
	competitors: EspnTennisCompetitor[];
	round?: EspnTennisRound;
	tournamentId?: number;
	type?: { id: string; text: string; slug: string };
}

export interface EspnTennisGrouping {
	grouping: {
		id: string;
		slug: string; // "mens-singles", "womens-singles", "mens-doubles", ...
		displayName: string;
	};
	competitions: EspnTennisCompetition[];
}

export interface EspnTennisEvent {
	id: string;
	uid: string;
	date: string;
	endDate?: string;
	name: string; // tournament name
	shortName: string;
	groupings: EspnTennisGrouping[];
}

export interface EspnTennisScoreboardResponse {
	leagues: Array<{
		id: string;
		name: string;
		abbreviation: string;
		slug: string;
	}>;
	events: EspnTennisEvent[];
}
