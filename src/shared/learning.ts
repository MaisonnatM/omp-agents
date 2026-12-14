/** The Learning module's state, which `learning.json` holds and the server alone writes, and the changes the page and the agent send. */

/** What a later recheck of a mistake found: the learner caught it alone, needed a hint, or missed it again. */
export const MISTAKE_OUTCOMES = ["caught", "hint", "missed"] as const;
export type MistakeOutcome = (typeof MISTAKE_OUTCOMES)[number];

/** Where the final exam on day one left a subskill: done alone, done with a hint, or not done even with a hint. */
export const FIRST_BUCKETS = ["alone", "hint", "stuck"] as const;
export type FirstBucket = (typeof FIRST_BUCKETS)[number];

/** The most skills a track's skill map holds, as the dashboard's skill-map block draws them. */
export const MAX_SKILLS = 12;

/** The real situation the track prepares for: where it happens, the time and tools at hand, and what success looks like. */
export interface LearningGoal {
	situation: string;
	time: string;
	tools: string;
	success: string;
}

/** One subskill of a track, 0 unaware to 5 can teach it. */
export interface Skill {
	name: string;
	level: number;
	/** `null` until the first try is sorted. */
	firstBucket: FirstBucket | null;
}

/** The learner's answer to the final exam on day one, before any lesson, set once and never overwritten. */
export interface FirstTry {
	/** `YYYY-MM-DD`. */
	at: string;
	/** Verbatim. */
	answer: string;
	/** 1, a guess, to 5, sure. */
	confidence: number;
}

/** A practitioner's source for one gap: their word for it, one good explanation, a real example and a counter-example. */
export interface Source {
	id: string;
	/** Empty when `title` cites a primary text by its section or timestamp alone. */
	url: string;
	/** The work, down to the exact section, page, or timestamp. */
	title: string;
	/** The name of the subskill it fixes. */
	gap: string;
	/** The practitioners' word for it. */
	term: string;
	explanation: string;
	example: string;
	counterExample: string;
}

/** One mistake, quoted as the learner made it, with what a later recheck should give and how it went. */
export interface Mistake {
	id: string;
	/** `YYYY-MM-DD`. */
	at: string;
	/** What the learner was trying to do. */
	trying: string;
	/** What the learner said or did, quoted. */
	said: string;
	/** What the learner missed. */
	missed: string;
	/** 1 to 5, how sure the learner was. */
	confidence: number;
	/** The smallest hint that unblocked it. */
	hint: string;
	/** What to give later, in a different setting, to check it stuck. */
	recheck: string;
	/** `null` until the recheck happens. */
	outcome: MistakeOutcome | null;
}

/** The lowest confidence at which a mistake counts as confident but wrong, which the coach rechecks first. */
export const CONFIDENT = 4;

/** Whether the learner was sure of `mistake`: it is shown « Sûr mais faux » and rechecked first. */
export const isConfidentMistake = ({ confidence }: Pick<Mistake, "confidence">): boolean => confidence >= CONFIDENT;

/** The one exercise the learner does next; a track holds no backlog. */
export interface NextExercise {
	/** `YYYY-MM-DD`. */
	at: string;
	assignment: string;
}

/** The end of week's unseen test, taken without AI, and how it went. */
export interface WeeklyTest {
	id: string;
	/** `YYYY-MM-DD`. */
	at: string;
	assignment: string;
	result: string;
}

/** One thing the user learns, from where they are to where they want to be, such as « Surf : passer du niveau 2 au niveau 4 ». */
export interface Track {
	id: string;
	title: string;
	/** Where the learner is, such as « niveau 2 » or « 5e ». */
	start: string;
	target: string;
	goal: LearningGoal;
	skills: Skill[];
	firstTry: FirstTry | null;
	sources: Source[];
	/** Oldest first. */
	mistakes: Mistake[];
	next: NextExercise | null;
	/** Oldest first. */
	tests: WeeklyTest[];
	/** ISO time. */
	createdAt: string;
	archived: boolean;
}

export interface LearningState {
	tracks: Track[];
}

export const EMPTY_LEARNING: LearningState = { tracks: [] };

export const EMPTY_GOAL: LearningGoal = { situation: "", time: "", tools: "", success: "" };

/** One change to the state; every change but `add-track` names its track. */
export type LearningChange =
	| { op: "add-track"; track: Track }
	| { op: "edit-track"; trackId: string; title: string; start: string; target: string; archived: boolean }
	| { op: "remove-track"; trackId: string }
	| { op: "set-goal"; trackId: string; goal: LearningGoal }
	| { op: "set-skills"; trackId: string; skills: Skill[] }
	| { op: "set-first-try"; trackId: string; firstTry: FirstTry }
	| { op: "add-source"; trackId: string; source: Source }
	| { op: "remove-source"; trackId: string; sourceId: string }
	| { op: "add-mistake"; trackId: string; mistake: Mistake }
	| { op: "edit-mistake"; trackId: string; mistake: Mistake }
	| { op: "remove-mistake"; trackId: string; mistakeId: string }
	| { op: "set-next"; trackId: string; next: NextExercise | null }
	| { op: "add-test"; trackId: string; test: WeeklyTest };

/** A track as the page or the agent first makes it: named, with nothing learned yet. */
export const newTrack = (id: string, title: string, start: string, target: string, createdAt: string): Track => ({
	id,
	title,
	start,
	target,
	goal: EMPTY_GOAL,
	skills: [],
	firstTry: null,
	sources: [],
	mistakes: [],
	next: null,
	tests: [],
	createdAt,
	archived: false,
});
