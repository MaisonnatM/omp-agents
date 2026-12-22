/**
 * The fold of one session transcript into what it links to and where it worked: the pull requests its calls submitted
 * or worked on, its /ship stage, arenas, saved Linear issues, headless mark, working directories, and changed files.
 * It saves and restores itself, so a server that starts resumes each transcript where the last one stopped.
 */
import { dirname, resolve, sep } from "node:path";
import { arrayOf, fields, type Guard, isBoolean, isNonEmpty, isNumber, isObject, isString, isTexts, nullable, oneOf, optional, parseAll, str, tagged } from "./json";
import type { SavedFold } from "./line-reader";
import { textOf, toolCallsOf, toolResultOf } from "./session-entries";
import { headKey, parseRemote, type PullRequest, type PullRequestLink, prKey, pullRequestOfUrl, type Repo, repoKey } from "./shared/github";
import { linearIssueIdsIn } from "./shared/linear";
import { located, within } from "../templates/omp/agent/extensions/shell/commands";
import { type ArenaRecord, LAND_SETBACKS, LAND_STAGES, type LandProgress, type LandReturn, SHIP_STAGES, SHIP_WORK, type ShipEntry, type ShipReturn, stageIndex } from "./shared/sessions";
import { messageItemsOf } from "./transcript";
import { changedPaths } from "./work";

/** The line `gh pr create` ends with. */
const GH_CREATED = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)[ \t\r]*$/gm;
const GH_PR_CREATE = /\bgh\s+pr\s+create\b/;
/** A `gh pr` call that acts on one PR, with its arguments up to the end of that shell command; not one quoted in another command. */
const GH_PR_ACTION = /(?:^|[;&|(\n])\s*gh\s+pr\s+(?:checkout|co|edit|comment|review|merge|ready)\b([^\n;&|)]*)/g;
const GIT_PUSH = /\bgit\s+(?:-C\s+\S+\s+)?push\b/;
const OWNER_REPO = /^([\w.-]+)\/([\w.-]+)$/;
/** omp's `pr://<n>` or `pr://<owner>/<repo>/<n>`, with or without `/diff/…` or `?comments=1` after it. */
const PR_URI = /^pr:\/\/(?:([\w.-]+)\/([\w.-]+)\/)?(\d+)(?:[/?#]|$)/;
/** A `read` of an address, such as `skill://x` or `https://…`, rather than of a file. */
const URI_SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;
/** A pull request's address in a prompt's prose. */
const PR_URL = /https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/g;
/** A PR number as a prompt writes it, `#7049`, `PR 7049`, or `PR#7049`; not `acme/webapp#7049` or `&#39;`. */
const PR_NUMBER = /\bPR[ \t]*#?[ \t]*(\d+)\b|(?<![\w&/])#(\d+)\b/gi;
/** `To github.com:acme/webapp.git`: git names the remote before the refs a push updated. */
const PUSH_REMOTE = /^To (\S+)\s*$/;
/** `   1a2b..3c4d  HEAD -> me/b`, ` * [new branch]  me/b -> me/b`, or ` + 1a2b...3c4d … (forced update)`; rejected and deleted refs do not match. */
const PUSHED_REF = /^\s*[+*]?\s*(?:\[new branch\]|[0-9a-f]{4,}\.\.\.?[0-9a-f]{4,})\s+\S+\s+->\s+(\S+)/;
/** Lines that can matter hold one of these; skipping the rest before `JSON.parse` is most of the startup scan. */
const MARKERS = ["github", "gh pr", "push", "pr://", "omp-ship.state", "omp-arena.state", "omp-agents.headless", '"cwd"', '"toolName":"edit"', '"toolName":"write"', '"name":"read"', '"name":"land"', "cd ", "-C ", "linear_save_issue", "createissue", "updateissue"];
/** How omp's line of a tool result starts, within its first {@link HEAD_CHARS} characters. */
const TOOL_RESULT = '"role":"toolResult"';
const HEAD_CHARS = 512;
/**
 * Whether line `line` may matter, before `JSON.parse`. A tool result, most of a transcript's bytes, only matters for the
 * files its `edit` or `write` changed, or when a call waits for its answer, which the caller checks first.
 */
function mayMatter(line: string): boolean {
	if (line.lastIndexOf(TOOL_RESULT, HEAD_CHARS) !== -1) return line.includes('"toolName":"edit"') || line.includes('"toolName":"write"') || line.includes('"toolName":"land"');
	return MARKERS.some(marker => line.includes(marker)) || line.includes('"role":"user"') || line.includes("skill-prompt");
}
/** omp's Linear MCP tool that creates or updates an issue, called directly or through a write to its `xd://` device; `save_issue` in sessions from before Linear split it in two. */
const SAVE_ISSUE = /(?:^|\/\/)mcp__linear_(?:save_issue|createissue|updateissue)$/;
/** The same tools run as a shell command, as omp runs MCP tools, but not a look at their `--help`. */
const SAVE_ISSUE_COMMAND = /(?:^|[;&|(]\s*)mcp-linear\s+(?:createissue|updateissue)\b(?![^|;&\n]*--help)/m;
/** The issue id a Linear answer gives as its `identifier`, in JSON or in the YAML it answers agents with. */
const IDENTIFIER = /\bidentifier"?:\s*"?([A-Z][A-Z\d]{0,9}-\d+)\b/g;
/** The ids of the issues a save's answer `text` names: by `identifier`, else by link, since a saved description may link to others. */
function savedIssueIds(text: string): string[] {
	const ids = [...text.matchAll(IDENTIFIER)].map(match => match[1]!);
	return ids.length > 0 ? [...new Set(ids)] : linearIssueIdsIn([text]);
}
/**
 * Where `located` starts a bash call that names no absolute `cwd`, so a relative `cd` keeps its path relative to the
 * session's directory, which the scan does not know: no real directory starts with a NUL.
 */
const SESSION_DIR = resolve("/\0");
const isShipStage = oneOf(SHIP_STAGES);
const isShipWork = oneOf(SHIP_WORK);
const isLandSetback = oneOf(LAND_SETBACKS);
const isLandProgress = fields<LandProgress>({
	stage: oneOf(LAND_STAGES),
	returns: arrayOf(fields<LandReturn>({ why: isLandSetback, count: (value): value is number => isNumber(value) && Number.isInteger(value) && value > 0 })),
});
/** No land returns: one value, so that a run that never went back keeps the same facts from one refresh to the next. */
const NO_LAND_RETURNS: readonly LandReturn[] = [];

/**
 * One pull request a transcript links to. `number` is a PR in the session's own repository, the one `origin`
 * names in its working directory. `branch` is a branch a push updated; it links to the PR whose head it is.
 * `named` marks a PR the session's own prompt links or names, as opposed to one a call worked on.
 */
export type PullRequestRef =
	| ({ kind: "pr"; link: PullRequestLink; named?: true } & PullRequest)
	| { kind: "number"; number: number; named?: true }
	| ({ kind: "branch"; branch: string; link: PullRequestLink } & Repo);

/** An omp `pr://` read of a PR in `repository`, or in the session's own when it names none; it links only a PR the session's own prompt names. */
interface ReadRef {
	kind: "read";
	repository: Repo | null;
	number: number;
}

export type FoundRef = PullRequestRef | ReadRef;
/** What a bash call's output can prove: the URL `gh pr create` prints, and the branches `git push` updated. */
interface Expected {
	created: boolean;
	pushed: boolean;
}

function refKey(ref: FoundRef): string {
	if (ref.kind === "pr") return prKey(ref);
	if (ref.kind === "read") return `read:${ref.repository ? repoKey(ref.repository) : ""}#${ref.number}`;
	return ref.kind === "number" ? `#${ref.number}` : headKey(ref, ref.branch);
}

const unquoted = (token: string): string => token.replace(/^["']|["']$/g, "");
/** The PR a `gh pr` action names by number or URL, in its `-R`/`--repo` repository or else the session's. */
function actedOn(args: string): PullRequestRef | null {
	const tokens = args.trim().split(/\s+/).map(unquoted);
	let repoText = "";
	let target = "";
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i]!;
		if (token === "-R" || token === "--repo") repoText = tokens[++i] ?? "";
		else if (token.startsWith("--repo=")) repoText = token.slice("--repo=".length);
		else if (target === "" && !token.startsWith("-")) target = token;
	}
	const url = pullRequestOfUrl(target);
	if (url) return { kind: "pr", link: "worked", ...url };
	// A branch name is left out: it does not say which PR it heads.
	const number = /^#?(\d+)$/.exec(target)?.[1];
	if (!number) return null;
	const repo = OWNER_REPO.exec(repoText);
	return repo ? { kind: "pr", link: "worked", owner: repo[1]!, repo: repo[2]!, number: Number(number) } : { kind: "number", number: Number(number) };
}

/** The branches `git push` output says it updated, with the GitHub repository it pushed to. */
function* pushedBranches(text: string): Generator<PullRequestRef> {
	let repo: Repo | null = null;
	for (const line of text.split("\n")) {
		const remote = PUSH_REMOTE.exec(line);
		if (remote) repo = parseRemote(remote[1]!);
		const ref = repo && PUSHED_REF.exec(line);
		if (repo && ref) yield { kind: "branch", ...repo, branch: ref[1]!.replace(/^refs\/heads\//, ""), link: "worked" };
	}
}

/** A /ship run's progress as its `omp-ship.state` entry records it, or `null` when it names no known stage. */
export function parseShipEntry(data: unknown): ShipEntry | null {
	if (!isObject(data)) return null;
	const { stage, work, issue, pr } = data;
	if (!isShipStage(stage)) return null;
	return {
		stage,
		...(isShipWork(work) ? { work } : {}),
		...(typeof issue === "string" ? { issue } : {}),
		...(typeof pr === "number" && Number.isInteger(pr) && pr > 0 ? { pr } : {}),
	};
}

/** No returns: one value, so that a run that never went back keeps the same facts from one refresh to the next. */
export const NO_RETURNS: readonly ShipReturn[] = [];

/**
 * `returns` with one more when `next`, the entry after `previous`, goes back to an earlier stage: for the live work
 * `previous` did, else the one `next` names, counted with the earlier returns between the same stages for the same work.
 */
function withReturn(returns: readonly ShipReturn[], previous: ShipEntry | null, next: ShipEntry): readonly ShipReturn[] {
	if (!previous || stageIndex(next.stage) >= stageIndex(previous.stage)) return returns;
	const back = { from: previous.stage, to: next.stage, work: previous.work ?? next.work ?? null };
	const at = returns.findIndex(other => other.from === back.from && other.to === back.to && other.work === back.work);
	return at < 0 ? [...returns, { ...back, count: 1 }] : returns.with(at, { ...returns[at]!, count: returns[at]!.count + 1 });
}

/** No arenas: one value, so that a session without any keeps the same facts from one refresh to the next. */
export const NO_ARENAS: readonly ArenaRecord[] = [];
/** No saved issues, one value for the same reason. */
export const NO_ISSUES: readonly string[] = [];

/** An arena as its `omp-arena.state` entry records it, or `null` when the entry lacks a task or two distinct runners; a judge that is a runner is dropped. */
export function parseArenaRecord(data: unknown): ArenaRecord | null {
	if (!isObject(data)) return null;
	const { task, runners, judge, base, grafts } = data;
	if (!isNonEmpty(task) || !Array.isArray(runners) || runners.length < 2 || !runners.every(isNonEmpty) || new Set(runners).size !== runners.length) return null;
	return {
		task,
		runners,
		judge: isNonEmpty(judge) && !runners.includes(judge) ? judge : null,
		base: isNonEmpty(base) && runners.includes(base) ? base : null,
		grafts: Array.isArray(grafts) ? grafts.flatMap(graft => (isObject(graft) && isNonEmpty(graft.from) && isNonEmpty(graft.what) ? [{ from: graft.from, what: graft.what }] : [])) : [],
	};
}

/** `arenas` with `arena` in place of the one naming the same runners, or after them when none does. */
function withArena(arenas: readonly ArenaRecord[], arena: ArenaRecord): ArenaRecord[] {
	const same = (other: ArenaRecord) => other.runners.length === arena.runners.length && other.runners.every(id => arena.runners.includes(id));
	const at = arenas.findIndex(same);
	return at < 0 ? [...arenas, arena] : arenas.with(at, arena);
}

/** A {@link SessionFactsScan} as it saves itself: every field plain JSON, each ordered set or map as an array in its order. */
export interface SessionFactsScanState {
	prompts: boolean;
	cwd: string | null;
	pending: [string, Expected][];
	savingIssues: string[];
	found: [string, FoundRef][];
	named: number[];
	ship: unknown;
	shipReturns: ShipReturn[];
	land: unknown;
	issues: string[];
	arenas: unknown[];
	headless: boolean;
	workDirs: string[];
	fileDirs: string[];
	changed: string[];
	unreadableLines: boolean;
}

const entryOf =
	<T>(guard: Guard<T>): Guard<[string, T]> =>
	(value): value is [string, T] =>
		Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && guard(value[1]);
const isNamed = optional(oneOf([true] as const));
const isFoundRef: Guard<FoundRef> = tagged<FoundRef, "kind">("kind", {
	pr: { link: oneOf(["submitted", "worked"] as const), named: isNamed, owner: isString, repo: isString, number: isNumber },
	number: { number: isNumber, named: isNamed },
	branch: { branch: isString, link: oneOf(["submitted", "worked"] as const), owner: isString, repo: isString },
	read: { repository: nullable(fields<Repo>({ owner: isString, repo: isString })), number: isNumber },
});
const isExpected = (value: unknown): value is Expected => isObject(value) && isBoolean(value.created) && isBoolean(value.pushed);
const isShipReturn = fields<ShipReturn>({ from: isShipStage, to: isShipStage, count: (value): value is number => isNumber(value) && Number.isInteger(value) && value > 0, work: nullable(isShipWork) });
const isSavedLand = (value: unknown): value is LandProgress | null => value === null || isLandProgress(value);
const isScanState = (value: unknown): value is SessionFactsScanState =>
	isObject(value) &&
	isBoolean(value.prompts) &&
	nullable(isString)(value.cwd) &&
	arrayOf(entryOf(isExpected))(value.pending) &&
	isTexts(value.savingIssues) &&
	arrayOf(entryOf(isFoundRef))(value.found) &&
	arrayOf(isNumber)(value.named) &&
	arrayOf(isShipReturn)(value.shipReturns) &&
	isSavedLand(value.land) &&
	isTexts(value.issues) &&
	Array.isArray(value.arenas) &&
	isBoolean(value.headless) &&
	isTexts(value.workDirs) &&
	isTexts(value.fileDirs) &&
	isTexts(value.changed) &&
	isBoolean(value.unreadableLines);

/** Folds one transcript's lines, in order, into the pull requests it names, each once. */
export class SessionFactsScan implements SavedFold<SessionFactsScanState> {
	/** Bash calls, then their background jobs, whose output has not been read yet, and what it can prove. */
	readonly #pending = new Map<string, Expected>();
	/** Whether the transcript's user prompts are the session's own: a subagent's is its assignment, which names what its parent worked on. */
	readonly #prompts: boolean;
	readonly found = new Map<string, FoundRef>();
	/** The PR numbers the session's own prompts name, `#7049` or `PR 7049`. */
	readonly named = new Set<number>();
	/** The run's progress as its latest `omp-ship.state` entry records it, `null` before one or after it stopped. */
	ship: ShipEntry | null = null;
	/** Each time the run went back to an earlier stage; a new array whenever one is added, emptied when the run stops. */
	shipReturns: readonly ShipReturn[] = NO_RETURNS;
	/** The land run from the first `land` call; a new object whenever it changes. */
	land: LandProgress | null = null;
	/** The ids of the issues its Linear calls created or updated; a new array whenever one is added. */
	issues: readonly string[] = NO_ISSUES;
	/** Calls that save a Linear issue whose result has not been read yet. */
	readonly #savingIssues = new Set<string>();
	/** The arenas the `arena` tool recorded, each replaced whole by a later entry naming the same runners. */
	arenas: readonly ArenaRecord[] = NO_ARENAS;
	/** omp ran the session as `omp -p` or `--mode json`, as the `headless-mark` extension records. */
	headless = false;
	/** The `cwd` arguments of bash calls as written, and the directories of the files `edit` and `write` changed, each once, the most recently used last. */
	readonly workDirs = new Set<string>();
	/** `workDirs`, the absolute directories its bash commands `cd` into, and those of the files it read: where a relative path in its text may start. Each once, the most recently used last. */
	readonly fileDirs = new Set<string>();
	/** A candidate line could not be parsed, so its working-directory evidence is incomplete. */
	unreadableLines = false;
	/** The transcript's working directory, from its `session` header. */
	#cwd: string | null = null;
	/** The paths its successful `edit` and `write` calls changed, as omp reported them, in first-touch order. */
	readonly #changed = new Set<string>();

	/** `prompts`: whether the transcript is the session's own, whose user prompts name the work the user asked for. */
	constructor(prompts: boolean) {
		this.#prompts = prompts;
	}

	/** Every changed file's absolute path, a relative one resolved against the transcript's cwd, in first-touch order. */
	changedPaths(): string[] {
		return [...this.#changed].map(path => resolve(this.#cwd ?? "/", path));
	}

	save(): SessionFactsScanState {
		return {
			prompts: this.#prompts,
			cwd: this.#cwd,
			pending: [...this.#pending],
			savingIssues: [...this.#savingIssues],
			found: [...this.found],
			named: [...this.named],
			ship: this.ship,
			shipReturns: [...this.shipReturns],
			land: this.land,
			issues: [...this.issues],
			arenas: [...this.arenas],
			headless: this.headless,
			workDirs: [...this.workDirs],
			fileDirs: [...this.fileDirs],
			changed: [...this.#changed],
			unreadableLines: this.unreadableLines,
		};
	}

	/** The scan `save` wrote down; `null` when `state` is not one. */
	static restore(state: unknown): SessionFactsScan | null {
		if (!isScanState(state)) return null;
		const ship = state.ship === null ? null : parseShipEntry(state.ship);
		const arenas = parseAll(state.arenas, parseArenaRecord);
		if ((state.ship !== null && !ship) || !arenas) return null;
		const scan = new SessionFactsScan(state.prompts);
		scan.#cwd = state.cwd;
		for (const [id, expected] of state.pending) scan.#pending.set(id, { created: expected.created, pushed: expected.pushed });
		for (const id of state.savingIssues) scan.#savingIssues.add(id);
		for (const [key, ref] of state.found) scan.found.set(key, ref);
		for (const number of state.named) scan.named.add(number);
		scan.ship = ship;
		if (state.shipReturns.length > 0) scan.shipReturns = state.shipReturns;
		scan.land = state.land as LandProgress | null;
		if (state.issues.length > 0) scan.issues = state.issues;
		if (arenas.length > 0) scan.arenas = arenas;
		scan.headless = state.headless;
		for (const dir of state.workDirs) scan.workDirs.add(dir);
		for (const dir of state.fileDirs) scan.fileDirs.add(dir);
		for (const path of state.changed) scan.#changed.add(path);
		scan.unreadableLines = state.unreadableLines;
		return scan;
	}

	applyLine(line: string): void {
		const backgrounding = this.#pending.size > 0 && line.includes('"jobId"');
		const answering = (this.#pending.size > 0 || this.#savingIssues.size > 0) && line.includes('"toolResult"');
		if (!backgrounding && !answering && !mayMatter(line)) return;
		let entry: unknown;
		try {
			entry = JSON.parse(line);
		} catch {
			this.unreadableLines = true;
			return;
		}
		if (!isObject(entry)) return;
		if (entry.type === "session") {
			this.#cwd = str(entry.cwd) ?? null;
			return;
		}
		if (entry.type === "custom") {
			if (entry.customType === "omp-agents.headless") this.headless = isObject(entry.data) && entry.data.headless === true;
			else if (entry.customType === "omp-ship.state") {
				// `ship_stage({stop: true})` writes `{stopped: true}` when the user says "no ship", which ends the run.
				if (isObject(entry.data) && entry.data.stopped === true) {
					this.ship = null;
					this.shipReturns = NO_RETURNS;
				}
				const ship = parseShipEntry(entry.data);
				if (ship) {
					this.shipReturns = withReturn(this.shipReturns, this.ship, ship);
					this.ship = ship;
				}
			} else if (entry.customType === "omp-arena.state") {
				const arena = parseArenaRecord(entry.data);
				if (arena) this.arenas = withArena(this.arenas, arena);
			}
			return;
		}
		if (entry.type === "custom_message" && entry.customType === "async-result" && typeof entry.content === "string") {
			// One notice carries the output of every job it delivers; only a bash job's is what `gh` or `git` printed.
			const jobs = isObject(entry.details) && Array.isArray(entry.details.jobs) ? entry.details.jobs : [];
			if (jobs.length === 0 || !jobs.every(job => isObject(job) && job.type === "bash")) return;
			const expected = jobs.map(job => this.#take(String(job.jobId)));
			this.#output(entry.content, { created: expected.some(e => e?.created), pushed: expected.some(e => e?.pushed) });
			return;
		}
		if (this.#prompts && (entry.type === "message" ? isObject(entry.message) && entry.message.role === "user" : entry.type === "custom_message" && entry.customType === "skill-prompt")) {
			for (const item of messageItemsOf(entry)) if (item.kind === "user" && item.from === null) this.#prompt(item.text);
			return;
		}
		if (entry.type !== "message" || !isObject(entry.message)) return;
		for (const call of toolCallsOf(entry.message)) {
			const cwd = call.name === "bash" && typeof call.args.cwd === "string" && call.args.cwd ? call.args.cwd : null;
			if (call.name === "bash" && typeof call.args.command === "string") {
				this.#command(call.id, call.args.command);
				if (SAVE_ISSUE_COMMAND.test(call.args.command)) this.#savingIssues.add(call.id);
				const from = cwd === null ? null : within(SESSION_DIR, cwd);
				for (const { dir } of located(call.args.command, from ?? SESSION_DIR)) {
					if (dir !== null && dir !== SESSION_DIR) this.#movedTo(dir.startsWith(`${SESSION_DIR}${sep}`) ? dir.slice(SESSION_DIR.length + 1) : dir);
				}
			}
			if (cwd) this.#workedIn(cwd);
			if (call.name === "read" && typeof call.args.path === "string") this.#read(call.args.path);
			if (SAVE_ISSUE.test(call.name) || (call.name === "write" && typeof call.args.path === "string" && SAVE_ISSUE.test(call.args.path))) this.#savingIssues.add(call.id);
			if (call.name === "land") this.land = { stage: "checks", returns: this.land?.returns ?? NO_LAND_RETURNS };
		}
		this.#toolResult(entry.message);
	}

	/** A tool result: a bash call or `wait` hands over what the command printed. */
	#toolResult(message: Record<string, unknown>): void {
		const result = toolResultOf(message);
		if (!result) return;
		const { callId, details } = result;
		if (!result.isError) {
			for (const path of changedPaths(result.toolName, details)) {
				this.#changed.add(path);
				this.#workedIn(dirname(path));
			}
		}
		if (callId !== undefined && this.#savingIssues.delete(callId) && !result.isError) {
			const saved = savedIssueIds(textOf(result.content)).filter(id => !this.issues.includes(id));
			if (saved.length > 0) this.issues = [...this.issues, ...saved];
		}
		if (result.toolName === "bash") {
			const expected = callId === undefined ? undefined : this.#take(callId);
			const job = isObject(details.async) ? details.async.jobId : undefined;
			// A call omp moved to the background finishes once its job does.
			if (expected && typeof job === "string") this.#pending.set(job, expected);
			this.#output(textOf(result.content), expected);
		} else if (result.toolName === "wait" && Array.isArray(details.jobs)) {
			for (const job of details.jobs) {
				if (!isObject(job) || job.type !== "bash" || typeof job.resultText !== "string") continue;
				this.#output(job.resultText, this.#take(String(job.id)));
			}
		} else if (result.toolName === "land") this.#landed(details);
	}

	/** A `land` result: landed, or nothing left to land, ends the run landed; a setback sends it back to the build. */
	#landed(details: Record<string, unknown>): void {
		const kind = isObject(details.result) ? details.result.kind : undefined;
		const returns = this.land?.returns ?? NO_LAND_RETURNS;
		if (kind === "landed" || kind === "nothing") this.land = { stage: "landed", returns };
		else if (isLandSetback(kind)) {
			const at = returns.findIndex(back => back.why === kind);
			this.land = { stage: "build", returns: at < 0 ? [...returns, { why: kind, count: 1 }] : returns.with(at, { ...returns[at]!, count: returns[at]!.count + 1 }) };
		}
	}

	#workedIn(dir: string): void {
		this.workDirs.delete(dir);
		this.workDirs.add(dir);
		this.#movedTo(dir);
	}

	#movedTo(dir: string): void {
		this.fileDirs.delete(dir);
		this.fileDirs.add(dir);
	}

	#take(id: string): Expected | undefined {
		const expected = this.#pending.get(id);
		this.#pending.delete(id);
		return expected;
	}

	#command(id: string, command: string): void {
		for (const [, args] of command.matchAll(GH_PR_ACTION)) {
			const ref = actedOn(args!);
			if (ref) this.#add(ref);
		}
		const expected = { created: GH_PR_CREATE.test(command), pushed: GIT_PUSH.test(command) };
		if (expected.created || expected.pushed) this.#pending.set(id, expected);
	}

	#read(path: string): void {
		const match = PR_URI.exec(path);
		if (!match) {
			// A file it read, such as a screenshot it checked, is often one its reply then names by its bare name.
			const dir = dirname(path);
			if (!URI_SCHEME.test(path) && dir !== ".") this.#movedTo(dir);
			return;
		}
		const [, owner, repo, number] = match;
		this.#add({ kind: "read", repository: owner && repo ? { owner, repo } : null, number: Number(number) });
	}

	/** The session's own prompt: a PR it links is work on it, and a PR number it writes names one. */
	#prompt(text: string): void {
		for (const [, owner, repo, number] of text.matchAll(PR_URL)) this.#add({ kind: "pr", link: "worked", named: true, owner: owner!, repo: repo!, number: Number(number) });
		for (const [, written, hashed] of text.matchAll(PR_NUMBER)) this.named.add(Number(written ?? hashed));
	}

	/** What a bash command printed, and what its command said the output can prove. */
	#output(text: string, expected: Expected | undefined): void {
		if (expected?.created) for (const [, owner, repo, number] of text.matchAll(GH_CREATED)) this.#add({ kind: "pr", link: "submitted", owner: owner!, repo: repo!, number: Number(number) });
		if (expected?.pushed) for (const ref of pushedBranches(text)) this.#add(ref);
	}

	/** A submission outranks work on the same PR, and work outranks the prompt naming it; either keeps the place the first had. */
	#add(ref: FoundRef): void {
		const key = refKey(ref);
		const known = this.found.get(key);
		if (!known || (ref.kind === "pr" && known.kind === "pr" && ((ref.link === "submitted" && known.link === "worked") || (known.named && !ref.named)))) this.found.set(key, ref);
	}
}
