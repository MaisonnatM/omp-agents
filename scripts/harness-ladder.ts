/**
 * The autonomy ladder: for each class of harness change, the rung that says whether the loop routine may apply it on
 * its own, computed from evidence alone. Applies are commits with a `Harness-Change` trailer on `main` and the loop
 * routine's commits on `refs/omp/memory`; reverts are `git revert` commits on `main` and the user's "undo" or "wrong"
 * in a loop run session; "unfreeze" in a loop run session lifts a freeze.
 *
 * Usage: bun scripts/harness-ladder.ts [--json] [--week], run from the omp-agents checkout.
 */
import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { isObject } from "../src/json";
import { listSessionFiles } from "../src/omp/sessions";
import { routinesFile } from "../src/paths";
import { textOf } from "../src/session-entries";
import { formatOf } from "../src/session-formats";
import { promptAuthor } from "../src/shared/transcript";
import { isUserPrompt } from "../src/transcript";

/** Harness fixes, then product changes to the dashboard: a new feature, a quality-of-life change, a removal, copy, visual polish, and speed. */
export const CLASSES = ["memory", "prompt", "lint", "gate-tighten", "gate-loosen", "code", "feature", "qol", "removal", "copy", "polish", "perf"] as const;
export type Class = (typeof CLASSES)[number];

export const STARTING_RUNGS: Record<Class, number> = {
	memory: 1,
	prompt: 1,
	lint: 1,
	"gate-tighten": 1,
	"gate-loosen": 0,
	code: 0,
	feature: 0,
	qol: 0,
	removal: 0,
	copy: 0,
	polish: 0,
	perf: 0,
};
/** The highest rung each class can climb to: a new feature or a removal always waits for the user, and the other product changes at most apply with a notice. */
export const CEILINGS: Record<Class, number> = {
	memory: 2,
	prompt: 2,
	lint: 2,
	"gate-tighten": 2,
	"gate-loosen": 2,
	code: 2,
	feature: 0,
	qol: 1,
	removal: 0,
	copy: 1,
	polish: 1,
	perf: 1,
};
/** Clean applies of a class in a row that move it up one rung. */
export const PROMOTION_STREAK = 5;
/** The built-in loop routine whose run sessions count as loop run sessions. */
export const LOOP_ROUTINE_ID = "harness-loop-daily";

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const CORRECTION = /\b(undo|wrong)\b/i;
const UNFREEZE = /\bunfreeze\b/i;

const isClass = (value: string): value is Class => (CLASSES as readonly string[]).includes(value);

/** A change the loop applied: a commit on `main` with a `Harness-Change` trailer, or a loop run session's commit on `refs/omp/memory`. */
export interface Apply {
	sha: string;
	at: number;
	class: Class;
	session: string;
	subject: string;
}

/** One revert of each entry of `classes`, a class repeated once per apply it undid; `shas` are the applies it undid. */
export interface Revert {
	at: number;
	classes: Class[];
	cause: "git" | "correction";
	shas: string[];
}

/** An "unfreeze" message in a loop run session. */
export interface Unfreeze {
	at: number;
}

export interface LadderEvents {
	applies: Apply[];
	reverts: Revert[];
	unfreezes: Unfreeze[];
}

export interface ClassState {
	rung: number;
	/** The rung that governs now: 0 for every class while the ladder is frozen. */
	effective: number;
	streak: number;
	applies7d: number;
	reverts7d: number;
}

export interface Ladder {
	classes: Record<Class, ClassState>;
	frozenSince: number | null;
	revertRate: { reverts: number; applies: number; rate: number | null };
	/** The applies of the last 7 days, oldest first, each with the effective rung its class had when it was applied. */
	recent: (Apply & { rung: number })[];
}

type Step = { at: number; order: number } & ({ kind: "revert"; class: Class } | { kind: "unfreeze" } | { kind: "clean"; class: Class } | { kind: "apply"; apply: Apply });

/** The ladder as of `now`, from the evidence at or before it; the rules live here alone, so that tests feed events directly. */
export function ladder({ applies, reverts, unfreezes }: LadderEvents, now: number): Ladder {
	const revertedAt = new Map<string, number>();
	for (const revert of reverts) for (const sha of revert.shas) revertedAt.set(sha, Math.min(revertedAt.get(sha) ?? Infinity, revert.at));
	const steps: Step[] = [];
	for (const revert of reverts) for (const name of revert.classes) steps.push({ at: revert.at, order: 0, kind: "revert", class: name });
	for (const { at } of unfreezes) steps.push({ at, order: 1, kind: "unfreeze" });
	for (const apply of applies) {
		const cleanAt = apply.at + WEEK;
		if ((revertedAt.get(apply.sha) ?? Infinity) > cleanAt) steps.push({ at: cleanAt, order: 2, kind: "clean", class: apply.class });
		steps.push({ at: apply.at, order: 3, kind: "apply", apply });
	}
	steps.sort((a, b) => a.at - b.at || a.order - b.order);

	const rungs = { ...STARTING_RUNGS };
	const streaks = Object.fromEntries(CLASSES.map(name => [name, 0])) as Record<Class, number>;
	let frozenSince: number | null = null;
	let lastRevert = -Infinity;
	const recent: Ladder["recent"] = [];
	for (const step of steps) {
		if (step.at > now) break;
		if (step.kind === "revert") {
			rungs[step.class] = Math.max(0, rungs[step.class] - 1);
			streaks[step.class] = 0;
			if (frozenSince === null && step.at - lastRevert <= WEEK) frozenSince = step.at;
			lastRevert = step.at;
		} else if (step.kind === "unfreeze") {
			if (frozenSince !== null && step.at > frozenSince) frozenSince = null;
		} else if (step.kind === "clean") {
			if (++streaks[step.class] === PROMOTION_STREAK) {
				rungs[step.class] = Math.min(CEILINGS[step.class], rungs[step.class] + 1);
				streaks[step.class] = 0;
			}
		} else if (step.at > now - WEEK) {
			recent.push({ ...step.apply, rung: frozenSince === null ? rungs[step.apply.class] : 0 });
		}
	}

	const inWeek = (at: number) => at > now - WEEK && at <= now;
	const classes = Object.fromEntries(
		CLASSES.map(name => [
			name,
			{
				rung: rungs[name],
				effective: frozenSince === null ? rungs[name] : 0,
				streak: streaks[name],
				applies7d: applies.filter(apply => apply.class === name && inWeek(apply.at)).length,
				reverts7d: reverts.filter(revert => inWeek(revert.at)).reduce((sum, revert) => sum + revert.classes.filter(c => c === name).length, 0),
			},
		]),
	) as Record<Class, ClassState>;
	const weekApplies = applies.filter(apply => inWeek(apply.at)).length;
	const weekReverts = reverts.filter(revert => inWeek(revert.at)).reduce((sum, revert) => sum + revert.classes.length, 0);
	return { classes, frozenSince, revertRate: { reverts: weekReverts, applies: weekApplies, rate: weekApplies > 0 ? weekReverts / weekApplies : null }, recent };
}

/** A commit as {@link LOG_FORMAT} prints it. */
export interface LoggedCommit {
	sha: string;
	at: number;
	parents: string[];
	changes: string[];
	sessions: string[];
	subject: string;
	body: string;
}

/** The `git log` format {@link parseLog} reads: committer time, so a commit counts from when it reached the branch. */
export const LOG_FORMAT =
	"--format=%x1e%H%x1f%ct%x1f%P%x1f%(trailers:key=Harness-Change,valueonly,separator=%x2c)%x1f%(trailers:key=Omp-Session,valueonly,separator=%x2c)%x1f%s%x1f%b";

const list = (text: string, separator: string) =>
	text
		.split(separator)
		.map(part => part.trim())
		.filter(Boolean);

export function parseLog(text: string): LoggedCommit[] {
	return list(text, "\x1e").map(record => {
		const [sha = "", at = "0", parents = "", changes = "", sessions = "", subject = "", body = ""] = record.split("\x1f");
		return { sha, at: Number(at) * 1000, parents: list(parents, " "), changes: list(changes, ","), sessions: list(sessions, ","), subject, body };
	});
}

/**
 * The applies among `commits`: those with a known `Harness-Change` class and an `Omp-Session` trailer, the trailer
 * read from the merge that landed the commit, as `sideOf` lists its second-parent side, when the commit has none.
 */
export function appliesOf(commits: readonly LoggedCommit[], sideOf: (merge: LoggedCommit) => string[] = () => []): Apply[] {
	const landedBy = new Map<string, string>();
	for (const merge of commits) {
		const session = merge.sessions[0];
		if (session === undefined || merge.parents.length < 2) continue;
		for (const sha of sideOf(merge)) if (!landedBy.has(sha)) landedBy.set(sha, session);
	}
	return commits.flatMap(({ sha, at, changes, sessions, subject }) => {
		const name = changes[0];
		const session = sessions[0] ?? landedBy.get(sha);
		return name !== undefined && isClass(name) && session !== undefined ? [{ sha, at, class: name, session, subject }] : [];
	});
}

/** The memory applies among `refs/omp/memory`'s commits: those a loop run session made. */
export function memoryAppliesOf(commits: readonly LoggedCommit[], loopSessions: ReadonlySet<string>): Apply[] {
	return commits.flatMap(({ sha, at, sessions, subject }) => {
		const session = sessions.find(id => loopSessions.has(id));
		return session === undefined ? [] : [{ sha, at, class: "memory" as const, session, subject }];
	});
}

const REVERTS = /This reverts commit ([0-9a-f]{7,40})/g;

/**
 * The reverts among `main`'s commits: each `This reverts commit <sha>` naming an apply, or a merge whose second-parent
 * side, as `sideOf` lists it, holds applies, each of which counts.
 */
export function gitRevertsOf(commits: readonly LoggedCommit[], applies: readonly Apply[], sideOf: (merge: LoggedCommit) => string[]): Revert[] {
	const bySha = new Map(applies.map(apply => [apply.sha, apply]));
	const commitsBySha = new Map(commits.map(commit => [commit.sha, commit]));
	const find = <T>(map: Map<string, T>, prefix: string) => map.get(prefix) ?? [...map].find(([sha]) => sha.startsWith(prefix))?.[1];
	return commits.flatMap(commit => {
		const undone = [...commit.body.matchAll(REVERTS)].flatMap(([, prefix = ""]) => {
			const apply = find(bySha, prefix);
			if (apply) return [apply];
			const merge = find(commitsBySha, prefix);
			return merge && merge.parents.length > 1 ? sideOf(merge).flatMap(sha => bySha.get(sha) ?? []) : [];
		});
		return undone.length === 0 ? [] : [{ at: commit.at, classes: undone.map(apply => apply.class), cause: "git" as const, shas: undone.map(apply => apply.sha) }];
	});
}

/** A message the user wrote in a session. */
export interface UserMessage {
	session: string;
	at: number;
	text: string;
}

/**
 * The corrections among the loop run sessions' user messages: an "undo" or "wrong" within 7 days after an apply of
 * the same session counts one revert of each class that session applied in those 7 days.
 */
export function correctionsOf(messages: readonly UserMessage[], applies: readonly Apply[]): Revert[] {
	return messages.flatMap(({ session, at, text }) => {
		if (!CORRECTION.test(text)) return [];
		const undone = applies.filter(apply => apply.session === session && apply.at < at && at - apply.at <= WEEK);
		if (undone.length === 0) return [];
		return [{ at, classes: [...new Set(undone.map(apply => apply.class))], cause: "correction" as const, shas: undone.map(apply => apply.sha) }];
	});
}

export const unfreezesOf = (messages: readonly UserMessage[]): Unfreeze[] => messages.filter(({ text }) => UNFREEZE.test(text)).map(({ at }) => ({ at }));

/** The session ids of the loop routine's runs in the routines file's JSON. */
export function loopSessionsOf(json: unknown): string[] {
	const routines = isObject(json) && Array.isArray(json.routines) ? json.routines : [];
	const loop = routines.find(routine => isObject(routine) && routine.id === LOOP_ROUTINE_ID);
	if (!isObject(loop) || !Array.isArray(loop.runs)) return [];
	return loop.runs.flatMap(run => {
		const outcome = isObject(run) && isObject(run.outcome) ? run.outcome : null;
		return outcome && (outcome.kind === "started" || outcome.kind === "command") && typeof outcome.sessionId === "string" ? [outcome.sessionId] : [];
	});
}

function git(repo: string, args: string[]): string {
	const done = Bun.spawnSync(["git", "-C", repo, ...args]);
	if (done.exitCode !== 0) throw new Error(`git ${args[0]} in ${repo}: ${done.stderr.toString().trim()}`);
	return done.stdout.toString();
}

/**
 * The user's messages in each session of `sessions`, and in the files that go on with them, oldest first, without each
 * session's first prompt, which the routine wrote.
 */
async function readUserMessages(sessions: ReadonlySet<string>): Promise<UserMessage[]> {
	const files = (await listSessionFiles()).flatMap(saved => {
		const session = sessions.has(saved.id) ? saved.id : saved.continuationOf !== undefined && sessions.has(saved.continuationOf) ? saved.continuationOf : null;
		return session === null ? [] : [{ session, path: saved.path }];
	});
	const bySession = new Map<string, UserMessage[]>();
	for (const { session, path } of files) {
		const format = formatOf(path);
		const messages = bySession.get(session) ?? [];
		for (const line of readFileSync(path, "utf8").split("\n")) {
			if (!format.messageLine.test(line)) continue;
			for (const entry of format.decode(line)) {
				if (!isObject(entry)) continue;
				const message = entry.type === "message" && isObject(entry.message) ? entry.message : entry.type === "custom_message" ? entry : null;
				if (!message || !isUserPrompt(message)) continue;
				const text = textOf(message.content);
				const at = typeof message.timestamp === "number" ? message.timestamp : Date.parse(String(entry.timestamp));
				if (promptAuthor(text).kind === "user" && Number.isFinite(at)) messages.push({ session, at, text });
			}
		}
		bySession.set(session, messages);
	}
	return [...bySession.values()].flatMap(messages => messages.sort((a, b) => a.at - b.at).slice(1));
}

/** The ladder's evidence in git repository `repo` and the routines file at `routinesPath`. */
export async function readEvents(repo: string, routinesPath: string = routinesFile): Promise<LadderEvents> {
	const loopSessions = new Set(existsSync(routinesPath) ? loopSessionsOf(JSON.parse(readFileSync(routinesPath, "utf8"))) : []);
	const main = parseLog(git(repo, ["log", "main", LOG_FORMAT]));
	const hasMemory = Bun.spawnSync(["git", "-C", repo, "rev-parse", "--verify", "-q", "refs/omp/memory"]).exitCode === 0;
	const memory = hasMemory ? parseLog(git(repo, ["log", "refs/omp/memory", LOG_FORMAT])) : [];
	const sideOf = (merge: LoggedCommit) => list(git(repo, ["rev-list", `${merge.sha}^1..${merge.sha}^2`]), "\n");
	const applies = [...appliesOf(main, sideOf), ...memoryAppliesOf(memory, loopSessions)];
	const messages = loopSessions.size === 0 ? [] : await readUserMessages(loopSessions);
	return { applies, reverts: [...gitRevertsOf(main, applies, sideOf), ...correctionsOf(messages, applies)], unfreezes: unfreezesOf(messages) };
}

export function formatLadder(state: Ladder, week: boolean): string {
	const table = [
		["class", "rung", "effective rung", "clean streak", "applies 7d", "reverts 7d"],
		...CLASSES.map(name => {
			const c = state.classes[name];
			return [name, String(c.rung), String(c.effective), String(c.streak), String(c.applies7d), String(c.reverts7d)];
		}),
	];
	const row = (cells: string[]) => `| ${cells.join(" | ")} |`;
	const lines = [row(table[0]!), row(table[0]!.map(() => "---")), ...table.slice(1).map(row), ""];
	lines.push(state.frozenSince === null ? "Freeze: not frozen." : `Freeze: frozen since ${new Date(state.frozenSince).toISOString()}; every effective rung is 0 until "unfreeze" in a loop run session.`);
	const { reverts, applies, rate } = state.revertRate;
	lines.push(`7-day revert rate: ${rate === null ? "n/a" : `${Math.round(rate * 100)}%`} (${reverts} reverts / ${applies} applies).`);
	if (week) {
		lines.push("", "Applies of the last 7 days:");
		if (state.recent.length === 0) lines.push("- none");
		for (const apply of state.recent) lines.push(`- ${new Date(apply.at).toISOString().slice(0, 10)} ${apply.class} rung ${apply.rung} ${apply.sha.slice(0, 7)} ${apply.subject}`);
	}
	return lines.join("\n");
}

if (import.meta.main) {
	const { values } = parseArgs({ options: { json: { type: "boolean", default: false }, week: { type: "boolean", default: false } } });
	const state = ladder(await readEvents(process.cwd()), Date.now());
	const shown = values.week ? state : { ...state, recent: undefined };
	console.log(values.json ? JSON.stringify(shown, null, 2) : formatLadder(state, values.week));
}
