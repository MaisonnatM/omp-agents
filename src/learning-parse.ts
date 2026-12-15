/**
 * Reading the Learning module's state and its changes from untyped JSON: `learning.json` and the changes of the page
 * and the agent. Fields the module does not know drop. The file is held to shapes and types alone, so a rule tightened
 * later never refuses data already saved; a change is also held to the length and range limits. A wrong field refuses
 * the whole state or change, and a change's refusal names the field and the rule it broke.
 */
import { isBoolean, isDay, isNonEmpty, isNumber, isObject, isSafeInteger, isString, oneOf, type Parsed } from "./json";
import { FIRST_BUCKETS, type FirstTry, type LearningChange, type LearningGoal, type LearningState, MAX_SKILLS, type Mistake, MISTAKE_OUTCOMES, type NextExercise, type Skill, type Source, type Track, type WeeklyTest } from "./shared/learning";

/** The longest id and short text, the longest note, and the most entries a list may hold, in a change. */
export const MAX_LEARNING_ID = 200;
export const MAX_LEARNING_TEXT = 200;
export const MAX_LEARNING_NOTE = 4000;
export const MAX_LEARNING_ITEMS = 500;
const MAX_URL = 2000;

/** Thrown inside the parse with the path of the wrong field and its rule, and caught where the parse starts. */
class Refused extends Error {}

function refuse(path: string, must: string): never {
	throw new Refused(`${path} ${must}`);
}

/** Reads one field at `path`, or throws why it cannot. */
type Read<T> = (value: unknown, path: string) => T;

const guard =
	<T>(is: (value: unknown) => value is T, must: string): Read<T> =>
	(value, path) =>
		is(value) ? value : refuse(path, must);

const orNull =
	<T>(read: Read<T>): Read<T | null> =>
	(value, path) =>
		value === null ? null : read(value, path);

/** An object with exactly the fields `shape` names, each read by its rule. */
const object =
	<T>(shape: { [K in keyof T]-?: Read<T[K]> }): Read<T> =>
	(value, path) => {
		if (!isObject(value) || Array.isArray(value)) refuse(path, "must be an object");
		return Object.fromEntries(Object.entries<Read<unknown>>(shape).map(([key, read]) => [key, read(value[key], `${path}.${key}`)])) as T;
	};

const list =
	<T>(item: Read<T>, max: number): Read<T[]> =>
	(value, path) => {
		if (!Array.isArray(value)) refuse(path, "must be a list");
		if (value.length > max) refuse(path, `must hold at most ${max} entries`);
		return value.map((entry, index) => item(entry, `${path}[${index}]`));
	};

const whole = (min: number, max: number): Read<number> => guard((value): value is number => isSafeInteger(value) && value >= min && value <= max, `must be a whole number from ${min} to ${max}`);

/** A number from `min` to `max`, rounded to the nearest whole number, since agents send halves such as 3.5. */
const rounded =
	(min: number, max: number): Read<number> =>
	(value, path) => {
		if (typeof value !== "number" || !Number.isFinite(value) || Math.round(value) < min || Math.round(value) > max) refuse(path, `must be a number from ${min} to ${max}`);
		return Math.round(value);
	};

/** What the fields of a state or a change must be, by kind of field. */
interface Rules {
	id: Read<string>;
	/** A short text that must say something, such as a title. */
	name: Read<string>;
	text: Read<string>;
	note: Read<string>;
	/** A note that must say something, such as an answer. */
	said: Read<string>;
	day: Read<string>;
	url: Read<string>;
	level: Read<number>;
	confidence: Read<number>;
	items: number;
}

const STRING = guard(isString, "must be a string");
const NUMBER = guard(isNumber, "must be a number");

const STORED: Rules = { id: STRING, name: STRING, text: STRING, note: STRING, said: STRING, day: STRING, url: STRING, level: NUMBER, confidence: NUMBER, items: Number.POSITIVE_INFINITY };

const textUpTo = (max: number, filled = false): Read<string> =>
	guard((value): value is string => isString(value) && value.length <= max && (!filled || isNonEmpty(value)), filled ? `must be 1 to ${max} characters, not only blanks` : `must be a string of at most ${max} characters`);

const SENT: Rules = {
	id: textUpTo(MAX_LEARNING_ID, true),
	name: textUpTo(MAX_LEARNING_TEXT, true),
	text: textUpTo(MAX_LEARNING_TEXT),
	note: textUpTo(MAX_LEARNING_NOTE),
	said: textUpTo(MAX_LEARNING_NOTE, true),
	day: guard(isDay, "must be a YYYY-MM-DD day"),
	url: guard((value): value is string => value === "" || (isString(value) && value.length <= MAX_URL && /^https?:\/\/\S+$/.test(value)), `must be empty or an http or https address of at most ${MAX_URL} characters`),
	level: whole(0, 5),
	confidence: rounded(1, 5),
	items: MAX_LEARNING_ITEMS,
};

/** The readers of every entry, held to `rules`. */
function readers(rules: Rules) {
	const goal = object<LearningGoal>({ situation: rules.note, time: rules.text, tools: rules.note, success: rules.note });
	const skill = object<Skill>({ name: rules.name, level: rules.level, firstBucket: orNull(guard(oneOf(FIRST_BUCKETS), `must be one of ${FIRST_BUCKETS.join(", ")}`)) });
	const firstTry = object<FirstTry>({ at: rules.day, answer: rules.said, confidence: rules.confidence });
	const source = object<Source>({ id: rules.id, url: rules.url, title: rules.name, gap: rules.text, term: rules.name, explanation: rules.note, example: rules.note, counterExample: rules.note });
	const mistake = object<Mistake>({
		id: rules.id,
		at: rules.day,
		trying: rules.note,
		said: rules.said,
		missed: rules.note,
		confidence: rules.confidence,
		hint: rules.note,
		recheck: rules.note,
		outcome: orNull(guard(oneOf(MISTAKE_OUTCOMES), `must be one of ${MISTAKE_OUTCOMES.join(", ")}`)),
	});
	const next = object<NextExercise>({ at: rules.day, assignment: rules.said });
	const test = object<WeeklyTest>({ id: rules.id, at: rules.day, assignment: rules.said, result: rules.note });
	const skills = list(skill, MAX_SKILLS);
	const track = object<Track>({
		id: rules.id,
		title: rules.name,
		start: rules.text,
		target: rules.text,
		goal,
		skills,
		firstTry: orNull(firstTry),
		sources: list(source, rules.items),
		mistakes: list(mistake, rules.items),
		next: orNull(next),
		tests: list(test, rules.items),
		createdAt: rules.id,
		archived: guard(isBoolean, "must be true or false"),
	});
	return { goal, skills, firstTry, source, mistake, next, test, track };
}

const STORED_READ = readers(STORED);
const SENT_READ = readers(SENT);

/** Each op's fields and the reader of each, which both checks a change and names the fields it keeps. */
const CHANGES: { [Op in LearningChange["op"]]: { [K in keyof Omit<Extract<LearningChange, { op: Op }>, "op">]-?: Read<Extract<LearningChange, { op: Op }>[K]> } } = {
	"add-track": { track: SENT_READ.track },
	"edit-track": { trackId: SENT.id, title: SENT.name, start: SENT.text, target: SENT.text, archived: guard(isBoolean, "must be true or false") },
	"remove-track": { trackId: SENT.id },
	"set-goal": { trackId: SENT.id, goal: SENT_READ.goal },
	"set-skills": { trackId: SENT.id, skills: SENT_READ.skills },
	"set-first-try": { trackId: SENT.id, firstTry: SENT_READ.firstTry },
	"add-source": { trackId: SENT.id, source: SENT_READ.source },
	"remove-source": { trackId: SENT.id, sourceId: SENT.id },
	"add-mistake": { trackId: SENT.id, mistake: SENT_READ.mistake },
	"edit-mistake": { trackId: SENT.id, mistake: SENT_READ.mistake },
	"remove-mistake": { trackId: SENT.id, mistakeId: SENT.id },
	"set-next": { trackId: SENT.id, next: orNull(SENT_READ.next) },
	"add-test": { trackId: SENT.id, test: SENT_READ.test },
};

const OPS = Object.keys(CHANGES) as LearningChange["op"][];

/** `read` over `value`, or the refusal it threw. */
function attempt<T>(read: () => T): Parsed<T, { error: string }> {
	try {
		return { ok: read() };
	} catch (err) {
		if (err instanceof Refused) return { error: err.message };
		throw err;
	}
}

/** What `learning.json` holds, or `null` for anything else. */
export function parseLearningState(value: unknown): LearningState | null {
	const parsed = attempt(() => object<LearningState>({ tracks: list(STORED_READ.track, Number.POSITIVE_INFINITY) })(value, "state"));
	return "ok" in parsed ? parsed.ok : null;
}

/** A change as the page or an agent sent it, with only the fields its `op` names, or why it is none. */
export function parseLearningChange(value: unknown): Parsed<LearningChange, { error: string }> {
	if (!isObject(value) || !oneOf(OPS)(value.op)) return { error: `change.op must be one of ${OPS.join(", ")}` };
	const op = value.op;
	return attempt(() => ({ op, ...object(CHANGES[op] as Record<string, Read<unknown>>)(value, "change") }) as LearningChange);
}

/** A mistake as an agent's edit leaves it, its fields merged over the stored one, or why it is none. */
export const parseLearningMistake = (value: unknown): Parsed<Mistake, { error: string }> => attempt(() => SENT_READ.mistake(value, "mistake"));
