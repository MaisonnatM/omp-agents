import { tmpdir } from "node:os";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { commands, located, parse, positionals, program, split } from "../shell/commands";
import { type Contract, type ShipState, STATE_ENTRY, type Stage } from "./stages";

/** Whether `path` names a file inside the repository: relative, and never climbing out through `..`. */
export function repoRelative(path: string): boolean {
	return /\S/.test(path) && !/^(?:[\\/~]|[A-Za-z]:)/.test(path) && !path.split(/[\\/]/).includes("..");
}

/** The test files `contract` plans to change, unless a constraint names `test-change`, the reason an existing test may change on purpose. */
export function plannedTestEdits(contract: Contract): string[] {
	if (contract.constraints.some(constraint => /test-change/i.test(constraint))) return [];
	return contract.files_to_change.filter(path => /\.test\.tsx?$/.test(path));
}

/** Why `contract` may not stand for a run on `issue`: a run with a ticket drafts its contract from that ticket, and names it as the source. */
export function contractSourceRefusal(contract: Contract, issue: string | undefined): string | undefined {
	if (!issue || contract.source?.trim().toUpperCase() === issue.trim().toUpperCase()) return undefined;
	const found = contract.source ? `names ${contract.source} as its source` : "names no source";
	return `The contract is not recorded: this run ships ${issue}, but the contract ${found}. Draft its goal, files_to_change, and done_when from ${issue}'s description and acceptance criteria, then record it again with source: "${issue}".`;
}

/** The stages that claim the change works, so each needs a passing check after the last file change. */
export const VERIFIED_STAGES: readonly Stage[] = ["draft_pr", "ready_gate"];
/** Tools whose call may change files in the checkout; a `task` subagent may edit, so it counts too. */
const EDIT_TOOLS: Record<string, true> = { edit: true, write: true, ast_edit: true, notebook: true, task: true };
/** Subagents that review or read and never change the checkout, so a `task` running only them leaves a passing check standing. */
const READ_ONLY_AGENTS: Record<string, true> = { "thermonuclear-reviewer": true, "thermo-nuclear-code-quality-review": true, "interface-reviewer": true, "untrusted-reader": true, scout: true, reviewer: true, "security-reviewer": true };
/** The temporary directories, which hold no checkout, so a file written there, such as a PR body, changes none. */
const TEMP_DIRS = [...new Set(["/tmp/", "/private/tmp/", `${tmpdir().replace(/\/+$/, "")}/`])];
/** A package script that checks the change, such as `test`, `test:agent`, `typecheck`, or `lint`. */
const CHECK_SCRIPT = /^(?:test|typecheck|lint|check|tsc|verify)(?:[:._-]|$)/;
/** A program that is itself a check. */
const CHECK_PROGRAMS: Record<string, true> = { tsc: true, vitest: true, jest: true, pytest: true, eslint: true, oxlint: true, biome: true, mypy: true, ruff: true, actionlint: true };
/** `uv run` options that take a value, which come between `run` and the program. */
const UV_RUN_VALUE_OPTIONS: Record<string, true> = { "--group": true, "--only-group": true, "--no-group": true, "--extra": true, "--with": true, "--with-requirements": true, "--with-editable": true, "--python": true, "-p": true, "--package": true, "--env-file": true, "--directory": true, "--project": true, "--index": true, "--default-index": true };
/** Words in front of the program they run, which a check may sit behind. */
const PREFIXES: Record<string, true> = { time: true, nice: true, nohup: true, command: true, exec: true };

/** A passing check's proof besides its command and result: the checkout it read, and that checkout's `contentFingerprint` while it ran, which stayed the same from its start to its end. */
export interface Proof {
	checkout: string;
	fingerprint: string;
}

/** One tool call of the session, with whether its result was an error, and for a passing check the `Proof` recorded for it, if any. */
export interface ToolRun extends Partial<Proof> {
	name: string;
	input: Record<string, unknown>;
	ok: boolean;
	/** For a check: it ran beside another tool call, so ship kept no proof for it. */
	beside?: true;
}

/** The fields of a session entry's message that `toolRuns` reads; omp's `SessionEntry` holds them. */
interface BranchMessage {
	role: string;
	content?: unknown;
	toolName?: string;
	toolCallId?: string;
	isError?: boolean;
}

/**
 * The tool calls in `entries`, a session branch, in the order their results arrived, then each call of `live`, by tool call id, that the branch
 * does not hold yet, each with the proof `proofs` holds for its id. On Cursor, omp appends a turn's tool calls and results to the session only
 * once the turn ends, and a turn there runs the whole prompt, so only `live`, the calls this session saw finish, holds them meanwhile.
 */
export function toolRuns(entries: readonly { type: string; message?: BranchMessage }[], proofs?: ReadonlyMap<string, Proof>, live?: ReadonlyMap<string, ToolRun>, beside?: ReadonlySet<string>): ToolRun[] {
	const inputs = new Map<string, Record<string, unknown>>();
	const runs: ToolRun[] = [];
	const held = new Set<string>();
	const proven = (id: string, run: ToolRun) => {
		const proof = proofs?.get(id);
		const marked = beside?.has(id) ? { ...run, beside: true as const } : run;
		runs.push(proof === undefined ? marked : { ...marked, ...proof });
	};
	for (const { type, message } of entries) {
		if (type !== "message" || !message) continue;
		if (message.role === "assistant" && Array.isArray(message.content)) {
			for (const block of message.content) {
				if (block?.type === "toolCall" && typeof block.id === "string") inputs.set(block.id, block.arguments ?? {});
			}
		} else if (message.role === "toolResult" && message.toolName) {
			const id = message.toolCallId ?? "";
			if (id) held.add(id);
			proven(id, { name: message.toolName, input: inputs.get(id) ?? {}, ok: message.isError !== true });
		}
	}
	for (const [id, run] of live ?? []) if (!held.has(id)) proven(id, run);
	return runs;
}

/** The single commands a repository's `.omp/land.json` lists as checks, each as its words; a shell line that runs several commands is left out. */
export function declaredChecks(landJson: string | undefined): string[][] {
	return landCommands(landJson, ["checks"]).flatMap(check => {
		const ran = commands(check);
		return ran.length === 1 && ran[0].length >= 2 ? ran : [];
	});
}

/** The commands `.omp/land.json` lists under `keys`, each as written, a list run at the same time flattened; none when the file is missing or not valid JSON. */
function landCommands(landJson: string | undefined, keys: readonly ("setup" | "checks")[]): string[] {
	let config: unknown;
	try {
		config = landJson ? JSON.parse(landJson) : undefined;
	} catch {
		return [];
	}
	if (!config || typeof config !== "object") return [];
	return keys.flatMap(key => {
		const entries = (config as Record<string, unknown>)[key];
		return Array.isArray(entries) ? entries.flat() : [];
	}).filter((command): command is string => typeof command === "string");
}

/**
 * `words`, one command, without its prefixes such as `time`, and each command it runs through a wrapper: `heavy.py`, `bunx` or `npx`,
 * `bun x` or `npm exec`, and `uv run`.
 */
function wrappedCommands(words: string[]): string[][] {
	const w = unprefixed(words);
	const heavy = heavyArgs(w);
	if (heavy) {
		const script = heavyScript(heavy);
		return script === undefined ? wrappedCommands(heavy) : commands(script).flatMap(wrappedCommands);
	}
	const [run = "", sub = ""] = w;
	const name = run.split("/").pop() ?? run;
	if (/^(?:bunx|npx|pnpx|uvx)$/.test(name)) return [w, ...wrappedCommands(w.slice(1))];
	if (/^(?:bun|npm|pnpm|yarn)$/.test(name) && /^(?:exec|x|dlx)$/.test(sub)) return [w, ...wrappedCommands(w.slice(2))];
	if (name === "uv" && sub === "run") {
		let i = 2;
		while (i < w.length && w[i].startsWith("-")) i += UV_RUN_VALUE_OPTIONS[w[i]] ? 2 : 1;
		return [w, ...wrappedCommands(w.slice(i))];
	}
	return [w];
}

/** Whether a command's `words` run a test, typecheck, or lint: one `declared` by the repository, a package `test` script or one named like a check, or a checker such as `tsc`; wrappers such as `heavy.py` and prefixes like `time` are looked through. */
export function isCheckCommand(words: string[], declared: string[][]): boolean {
	return wrappedCommands(words).some(w => runsCheck(w, declared));
}

/** Whether `w`, one command without prefixes or wrappers, runs a test, typecheck, or lint, as `isCheckCommand` reads it. */
function runsCheck(w: string[], declared: string[][]): boolean {
	if (w.length === 0) return false;
	if (declared.some(check => check.every((word, i) => w[i] === word))) return true;
	const [run, sub = "", script = ""] = w;
	const name = run.split("/").pop() ?? run;
	if (CHECK_PROGRAMS[name]) return true;
	if (/^(?:bun|npm|pnpm|yarn)$/.test(name)) {
		if (name === "pnpm" || name === "yarn") return sub === "test" || (sub === "run" ? CHECK_SCRIPT.test(script) : CHECK_SCRIPT.test(sub) || CHECK_PROGRAMS[sub] === true);
		return sub === "test" || (sub === "run" && CHECK_SCRIPT.test(script));
	}
	if (name === "cargo") return /^(?:test|check|clippy|nextest)$/.test(sub);
	if (name === "go") return sub === "test" || sub === "vet";
	if (name === "make" || name === "just" || name === "task") return sub.split(":").some(part => CHECK_SCRIPT.test(part));
	if (/^python3?$/.test(name)) return sub === "-m" && CHECK_PROGRAMS[script] === true;
	if (name === "astro") return sub === "check";
	if (name === "playwright") return sub === "test";
	if (name === "pre-commit") return sub === "run";
	if (name === "prettier") return w.includes("--check") || w.includes("-c");
	if (name === "terraform" || name === "tofu") return sub === "validate" || (sub === "fmt" && w.includes("-check"));
	return false;
}

/** A command's `words` without the prefixes, such as `time` or `timeout <seconds>`, that run the rest. */
function unprefixed(words: string[]): string[] {
	let w = words;
	while (w.length > 0 && PREFIXES[w[0]]) w = w.slice(1);
	return w[0] === "timeout" ? w.slice(2) : w;
}

/** The arguments `w`, an unprefixed command, passes to `heavy.py`, or `undefined` when it does not run it. */
function heavyArgs(w: string[]): string[] | undefined {
	const heavy = w.findIndex(word => word.endsWith("heavy.py"));
	return heavy !== -1 && heavy <= 1 ? w.slice(heavy + 1) : undefined;
}

/** The shell script `heavy.py` runs when its arguments are one, or `undefined` when they are the command itself. */
function heavyScript(args: string[]): string | undefined {
	// The shell applies redirections such as `2>&1`, so heavy.py gets the script alone.
	const script = positionals(args);
	return script.length === 1 ? script[0] : undefined;
}

/** The files an edit-tool call names: its `path`, or the file headers of an `edit` patch (`@@:open <path>` or `[<path>#<hash>]`). */
function editedPaths(input: Record<string, unknown>): string[] {
	if (typeof input.path === "string") return [input.path];
	if (typeof input.input !== "string") return [];
	return [...input.input.matchAll(/^(?:@@:open (.+?)|\[([^\]#\n]+)#\w+\])\s*$/gm)].map(match => (match[1] ?? match[2]).trim());
}

/** The agents a `task` call spawns: one per entry of `tasks`, `undefined` for an entry that names none and so runs the default editing agent. */
function spawnedAgents(input: Record<string, unknown>): (string | undefined)[] {
	const tasks = Array.isArray(input.tasks) ? input.tasks : [input];
	return tasks.map(task => (task && typeof task === "object" && "agent" in task && typeof task.agent === "string" ? task.agent : undefined));
}

/**
 * Whether `run` is a tool call that may have changed files in a checkout: a successful edit or write, unless every file it names is an
 * internal URL or in the temporary directory, such as a PR body in `/tmp` or a `proc://<job>/kill`; or any `task` call, even a failed one,
 * unless every agent it spawns only reads, such as a thermonuclear or interface review.
 */
export function mayChangeFiles(run: ToolRun): boolean {
	if (EDIT_TOOLS[run.name] !== true) return false;
	if (run.name === "task") {
		const agents = spawnedAgents(run.input);
		return agents.length === 0 || !agents.every(agent => agent !== undefined && READ_ONLY_AGENTS[agent]);
	}
	if (!run.ok) return false;
	const paths = editedPaths(run.input);
	// An internal URL, such as `local://` or `proc://<job>/kill`, or a temporary file lies outside any checkout.
	return paths.length === 0 || !paths.every(path => /^[a-z][\w+.-]*:\/\//i.test(path) || TEMP_DIRS.some(dir => path.startsWith(dir)));
}

/** The command line of `run` when it is a bash call that exited 0 and ran in the foreground. */
const passedCommand = (run: ToolRun) => (run.name === "bash" && run.ok && run.input.async !== true && typeof run.input.command === "string" ? run.input.command : undefined);

/** Whether `line` runs a check whose own exit code decides the line's, so the line exiting 0 shows the check passed. */
function passesCheck(line: string, declared: string[][]): boolean {
	return parse(line).some(({ words, end }) => {
		const run = program(words).words;
		return run.length > 0 && isCheckCommand(run, declared) && decidesExit(line, end);
	});
}

/**
 * Whether `run`, which `mayChangeFiles` does not count, may still have written files: a bash call other than one running only checks,
 * `PLAIN` commands, and commands of `quiet`, such as the format checks `.omp/ci-local.json` maps, with no redirection to a file, such as
 * `bun test 2>&1 | tail -5` or `npm run format:check | tail -3`, a redirection to `/dev/null` aside, and the read-only `gh` and `git`
 * subcommands of `READ_SUBCOMMANDS`, such as `gh pr checks`, and no `$` expansion or substitution, even quoted, nor a backslash outside single quotes or a brace outside quotes, unless the line holds `env`, an assignment, `-c`, `--config`, `--ext-diff`, or `--textconv`. An eval, such as the one that commits through the commit helper after the
 * checks, voids only a fingerprinted check, whose checkout it changed.
 */
function mayWriteUnseen(run: ToolRun, declared: string[][], quiet: string[][] = []): boolean {
	if (run.name !== "bash") return false;
	const command = run.input.command;
	if (typeof command !== "string" || /[$`]|[<>]\(/.test(command) || command.replace(/'[^']*'/g, "").includes("\\") || /[{}]/.test(command.replace(/'[^']*'|"[^"]*"/g, "")) || /[<>]/.test(command.replace(/(?<=^|\s)[12]?>&[12](?=\s|$)|(?<=^|\s)[12&]?>\s*\/dev\/null(?=\s|$|[;&|])/g, " "))) return true;
	const runsOther = split(command).some(words => words.some(word => word === "env" || /^[A-Za-z_]\w*=|^(?:--ext-diff|--textconv|-c|--config)(?:=|$)/.test(word)));
	const reads = (words: string[]) => READS[words[0] ?? ""] === true || (!runsOther && (READ_SUBCOMMANDS[words.slice(0, 2).join(" ")] === true || READ_SUBCOMMANDS[words.slice(0, 3).join(" ")] === true));
	return !commands(command).every(words => !writesOutput(words) && (PLAIN.has(words[0] ?? "") || reads(words) || isCheckCommand(words, declared) || isCheckCommand(words, quiet)));
}

/** Whether `words` write a file through an argument, such as `git diff --output=<file>`, or run a command, such as `rg --pre`. */
const writesOutput = ([run, ...args]: string[]) => args.some(word => (run === "rg" && /^--pre(?:=|$)/.test(word)) || (run === "git" && /^--output(?:=|$)/.test(word)));

/** `gh` and `git` subcommands that read GitHub or the repository and write no file; `git diff`, `log`, and `show` may run an external diff driver. */
const READ_SUBCOMMANDS: Record<string, true> = { "gh pr checks": true, "gh pr view": true, "gh pr list": true, "gh pr diff": true, "gh run view": true, "gh run list": true, "git status": true };

/** Commands that write no file, beside `PLAIN` ones, which a bash call may run between a check and a stage. */
const READS: Record<string, true> = { set: true, sleep: true, ls: true, pwd: true, which: true };

/**
 * The last bash check that exited 0, where its own exit code decided its line's, the last tool call that may have changed files after it,
 * or in a session where no check passed, and the last call after it that `mayWriteUnseen`, a run of `formats` aside.
 */
function lastCheck(runs: ToolRun[], declared: string[][], formats: string[] = []): { check?: ToolRun; edit?: ToolRun; unseen?: ToolRun } {
	// Each format check's words, which `mayWriteUnseen` counts as writing no file.
	const quiet = formats.flatMap(format => commands(format).slice(0, 1));
	let edit: ToolRun | undefined;
	let unseen: ToolRun | undefined;
	let check: ToolRun | undefined;
	for (const run of runs) {
		const command = passedCommand(run);
		if (mayChangeFiles(run)) {
			edit = run;
		} else if (command !== undefined && passesCheck(command, declared)) {
			check = run;
			edit = undefined;
			unseen = undefined;
		} else if (mayWriteUnseen(run, declared, quiet)) {
			unseen = run;
		}
	}
	return { check, edit, unseen };
}

/** The last bash check that exited 0 where its own exit code decided its line's, the proof `verificationRefusal` weighs, or `undefined` when none did. */
export function lastPassingCheck(runs: ToolRun[], declared: string[][]): ToolRun | undefined {
	return lastCheck(runs, declared).check;
}

/** The first line of a command, cut to a length a refusal or the trace can quote. */
export const commandLine = (command: string) => command.split("\n")[0].slice(0, 120);

/**
 * Why `stage` may not be recorded yet, or `undefined` when it may: a stage that claims the change works needs a bash check, such as the
 * tests or the typecheck, that exited 0 in this session. One with a recorded fingerprint counts while it is `fingerprint`, its checkout's
 * content now, whatever ran after it, so a bash or eval command or a subagent that changed the checkout voids it and an edit put back keeps it;
 * one without, such as a check run beside another call, counts only when no call after it may have changed files, a bash call that
 * `mayWriteUnseen` included, since nothing shows what such a call wrote; a run of `formats`, the format checks `.omp/ci-local.json` maps, writes none.
 */
export function verificationRefusal(stage: Stage, runs: ToolRun[], declared: string[][], fingerprint?: string, targeted: string[] = [], formats: string[] = []): string | undefined {
	const { check, edit, unseen } = lastCheck(runs, declared, formats);
	if (check && (check.fingerprint === undefined ? !edit && !unseen : check.fingerprint === fingerprint)) return undefined;
	const counted = targeted.filter(command => commands(command).some(words => isCheckCommand(words, declared)));
	const checks = counted.length > 0
		? `, ${list(counted)} from ${TARGETED_CHECKS} for the files the branch changes,`
		: declared.length > 0 ? `, such as ${declared.map(words => `\`${words.join(" ")}\``).join(", ")} from .omp/land.json,` : "";
	const again = `Run the repository's checks${checks}${check ? " again" : ""} in this session with bash and without async, fix what fails, then record ${stage} again and quote each check's result line in your report.`;
	if (check && !edit && check.fingerprint === undefined && unseen) {
		const passed = `\`${commandLine(String(check.input.command))}\` passed`;
		if (check.beside) return `${stage} is not recorded: ${passed} beside another tool call, so ship holds no fingerprint of its checkout, and a \`${unseen.name}\` call after it may have changed files. ${again} Run each check alone in its own bash call so ship can fingerprint its checkout.`;
		const cancelled = typeof unseen.input.command === "string" ? `the bash call \`${commandLine(unseen.input.command)}\`` : `a \`${unseen.name}\` call`;
		return `${stage} is not recorded: ${passed}, but ship could not fingerprint its checkout, so ${cancelled} after it cancelled that pass: it runs more than checks and may have changed files. ${again}`;
	}
	if (check && !edit) {
		const passed = `\`${commandLine(String(check.input.command))}\` passed in ${check.checkout}`;
		const why = fingerprint === undefined ? `ship cannot read that checkout again to show its files still read as when ${passed}` : `the files of that checkout changed since ${passed}, though no edit, write, or task call came after it: a bash or eval command, or a subagent's changes, wrote them`;
		return `${stage} is not recorded: ${why}. ${again}`;
	}
	const since = edit ? ` since the last \`${edit.name}\` call` : "";
	return `${stage} is not recorded: no test, typecheck, or lint command passed in this session${since}, so nothing shows the change works. ${again} ${OWN_EXIT}`;
}

/** The PR's failing CI checks when a Fix CI round started, the local commands a repository's `.omp/ci-local.json` maps them to, and the checks it maps to none. */
export interface CiLocal {
	failing: string[];
	commands: string[];
	unmapped: string[];
}

/**
 * The local commands `.omp/ci-local.json` maps `failing` to: the file is an object whose keys are check-name patterns, case-insensitive
 * regular expressions, and whose values are a command or a list of them, such as `{"^lint$": ["npm run lint", "npm run typecheck"]}`.
 */
export function ciLocal(ciLocalJson: string | undefined, failing: string[]): CiLocal {
	const entries = commandEntries(ciLocalJson);
	const mapped = new Set<string>();
	const unmapped: string[] = [];
	for (const name of failing) {
		const hits = entries.filter(([pattern]) => {
			try {
				return new RegExp(pattern, "i").test(name);
			} catch {
				return false;
			}
		});
		if (hits.length === 0) unmapped.push(name);
		for (const command of hits.flatMap(([, run]) => mappedCommands(run))) mapped.add(command);
	}
	return { failing, commands: [...mapped], unmapped };
}

/** The entries of `.omp/ci-local.json` or `.omp/targeted-checks.json`, pattern to command or commands; none when the file is missing or not a JSON object. */
function commandEntries(json: string | undefined): [string, unknown][] {
	let map: unknown;
	try {
		map = json ? JSON.parse(json) : undefined;
	} catch {
		map = undefined;
	}
	return map && typeof map === "object" && !Array.isArray(map) ? Object.entries(map) : [];
}

/** The file where a repository declares, by path glob, the checks a finished change must show for the files it touches. */
export const TARGETED_CHECKS = ".omp/targeted-checks.json";

/**
 * The commands `targetedJson`, the text of `.omp/targeted-checks.json`, names for `files`: the file is an object whose keys are
 * repository-relative path globs and whose values are a command or a list of them, as in `.omp/ci-local.json`, and a file needs the
 * commands of every glob it matches, in the file's order, each once.
 */
export function targetedChecks(targetedJson: string | undefined, files: string[]): string[] {
	if (files.length === 0) return [];
	const found = new Set<string>();
	for (const [pattern, run] of commandEntries(targetedJson)) {
		const glob = new Bun.Glob(pattern);
		if (files.some(file => glob.match(file))) for (const command of mappedCommands(run)) found.add(command);
	}
	return [...found];
}

/** The commands one `.omp/ci-local.json` or `.omp/targeted-checks.json` value names, each trimmed with its spaces collapsed. */
function mappedCommands(run: unknown): string[] {
	return [run].flat().flatMap(command => (typeof command === "string" && /\S/.test(command) ? [command.trim().replace(/\s+/g, " ")] : []));
}

/** A command that checks formatting without changing files, such as `prettier --check .`, `npm run format:check`, `cargo fmt --check`, or `dprint check`. */
const FORMAT_CHECK = /\bprettier\b.*\s(?:--check|-c|--list-different|-l)(?:\s|$)|\b(?:format|fmt)[:._-]check\b|\bcheck[:._-](?:format|fmt)\b|\b(?:oxfmt|biome\s+format|ruff\s+format|cargo\s+fmt|terraform\s+fmt|tofu\s+fmt)\b.*\s--?check\b|\bdprint\s+check\b/;

/**
 * The commands `.omp/ci-local.json` maps any CI check to that check formatting. A line wrapped by hand passes the tests and the typecheck,
 * then fails CI's format check, so draft_pr and ready_gate wait for these too.
 */
export function formatChecks(ciLocalJson: string | undefined): string[] {
	return [...new Set(commandEntries(ciLocalJson).flatMap(([, run]) => mappedCommands(run)).filter(command => FORMAT_CHECK.test(command)))];
}

/** `items` as a comma-separated list of code spans. */
const list = (items: string[]) => items.map(item => `\`${item}\``).join(", ");

/** The last tool call of `runs` that may have changed files, as the ` since the last \`<tool>\` call` a refusal quotes, or an empty string when none did. */
function sinceLastEdit(runs: ToolRun[]): string {
	const edit = runs.findLast(mayChangeFiles);
	return edit ? ` since the last \`${edit.name}\` call` : "";
}

/** How a refusal says why a passing bash line may not count for a command it ran. */
const OWN_EXIT = "A command counts only when its own exit code decides the line's: piped into another command it needs `set -o pipefail`, and a `;` or new line after it needs `set -e`, while a `||` or `&` after it never counts.";

/**
 * Whether a failure of the command ending at `end` of `line`, a bash command line, fails the whole line: the separators after it decide.
 * `&&` keeps it; a pipe right after it hides it unless `pipefail` is set; `;` or a new line hides it unless `set -e` is set and no `&&` came
 * before, since `set -e` skips a failure inside an `&&` chain; `||` and `&` always hide it.
 */
function decidesExit(line: string, end: number): boolean {
	const pipefail = /\bpipefail\b/.test(line);
	const errexit = /\bset\s+(?:-[a-zA-Z]*e|-o\s+errexit\b)/.test(line);
	let chained = false;
	let piped = false;
	for (const [separator] of line.slice(end).replace(/\\\n|\d*>&\d*-?|&>>?/g, " ").matchAll(/\|\||&&|\|&?|[;&\n]/g)) {
		if (separator === "|" || separator === "|&") {
			if (!chained && !piped && !pipefail) return false;
			piped = true;
		} else if (separator === "&&") {
			chained = true;
		} else if (separator === "||" || separator === "&" || chained || !errexit) {
			return false;
		}
	}
	return true;
}

/** The commands of `commands` that no foreground bash call ran with exit 0 after the last tool call that may have changed files, matched as whole words anywhere in its line where its own exit code decides the line's. */
function missingCommands(runs: ToolRun[], commands: string[]): string[] {
	const passed = runs.slice(runs.findLastIndex(mayChangeFiles) + 1).flatMap(run => passedCommand(run)?.replace(/[ \t]+/g, " ") ?? []);
	return commands.filter(command => {
		const words = new RegExp(`(?:^|[\\s;&|('"])${command.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[\\s;&|)'"])`, "g");
		return !passed.some(line => [...line.matchAll(words)].some(match => decidesExit(line, match.index + match[0].length)));
	});
}

/**
 * The commands of `targeted` that still lack a pass, read as `verificationRefusal` reads the last check: a foreground bash call that exited 0
 * with a parsed command of its line, or one it wraps, starting with the command's words and its own exit code deciding the line's, counts while
 * its recorded fingerprint is `fingerprint`, the checkout's content now, or, with none recorded, when no call after it may have changed files,
 * a bash call that `mayWriteUnseen` included.
 */
export function missingTargeted(runs: ToolRun[], targeted: string[], fingerprint?: string): string[] {
	const declared = targeted.map(command => commands(command)[0] ?? []);
	return targeted.filter(command => {
		const want = commands(command)[0] ?? [];
		let pass: ToolRun | undefined;
		let changed = false;
		for (const run of runs) {
			const line = passedCommand(run);
			if (mayChangeFiles(run)) {
				changed = true;
			} else if (line !== undefined && parse(line).some(({ words, end }) => wrappedCommands(program(words).words).some(w => want.every((word, i) => w[i] === word)) && decidesExit(line, end))) {
				pass = run;
				changed = false;
			} else if (mayWriteUnseen(run, declared)) {
				changed = true;
			}
		}
		return !pass || (pass.fingerprint === undefined ? changed : pass.fingerprint !== fingerprint);
	});
}

/**
 * What a recorded verified stage says about `targeted`, the commands `.omp/targeted-checks.json` names for the branch's files, of which `missing`
 * did not pass since the checkout last changed, or, when `unread`, that the branch's files could not be read; it observes and never refuses.
 */
export function targetedNote(targeted: string[], missing: string[], unread = false): string {
	if (unread) return `Targeted checks, observed and not enforced: ${TARGETED_CHECKS} exists, but the branch's changed files could not be read, so none were worked out.\n`;
	if (targeted.length === 0) return "";
	if (missing.length === 0) return `Targeted checks: ${list(targeted)}, which ${TARGETED_CHECKS} names for the files the branch changes, passed after the last change.\n`;
	return `Targeted checks, observed and not enforced: of ${list(targeted)}, which ${TARGETED_CHECKS} names for the files the branch changes, ${list(missing)} did not pass in this session after the last change.\n`;
}

/** Why `stage` may not be recorded while a command of `formats`, the format checks `formatChecks` found, did not pass after the last tool call that may have changed files, or `undefined` when each did. */
export function formatRefusal(stage: Stage, runs: ToolRun[], formats: string[]): string | undefined {
	const missing = missingCommands(runs, formats);
	if (missing.length === 0) return undefined;
	return `${stage} is not recorded: the format check ${list(missing)}, which .omp/ci-local.json maps a CI check to, did not pass in this session${sinceLastEdit(runs)}. Tests and the typecheck pass on lines wrapped by hand, and CI's format check then fails. Run the repository's formatter on the files you changed, then run ${list(missing)} with bash and without async, and record ${stage} again. ${OWN_EXIT}`;
}

/**
 * Why a `git push` during a Fix CI round may not run, or `undefined` when it may, so CI failures are reproduced locally rather than on GitHub:
 * every command `ci` maps the failing checks to must exit 0 after the last tool call that may have changed files, as whole words anywhere
 * in a bash command line, so a `cd`, a wrapper such as `timeout`, or extra arguments may surround it, but only where its own exit code
 * decides the line's, so `check | tail` or `check || true` does not count; with none mapped, any bash check must.
 */
export function pushRefusal(runs: ToolRun[], declared: string[][], ci: CiLocal): string | undefined {
	const since = sinceLastEdit(runs);
	if (ci.commands.length > 0) {
		const missing = missingCommands(runs, ci.commands);
		if (missing.length === 0) return undefined;
		const unmapped = ci.unmapped.length > 0 ? ` No entry maps ${list(ci.unmapped)}, so also run the \`run:\` steps of its CI job.` : "";
		return `Blocked: this push ends a Fix CI round, and of the local commands .omp/ci-local.json maps the failing checks ${list(ci.failing)} to, ${list(missing)} did not pass in this session${since}. Run each with bash and without async, fix what fails, then push again. ${OWN_EXIT}${unmapped}`;
	}
	const { check, edit } = lastCheck(runs, declared);
	if (check && !edit) return undefined;
	const why = ci.failing.length === 0 ? "the failing check names are unknown" : `no entry of .omp/ci-local.json maps the failing checks ${list(ci.failing)}`;
	return `Blocked: this push ends a Fix CI round, and no test, typecheck, or lint command passed in this session${since}. Run locally the commands of each failing CI job (its \`run:\` steps under .github/workflows) with bash and without async, fix what fails, then push again. Warning: ${why}, so any passing check unlocks this push; map each failing check name to its local commands in the repository's .omp/ci-local.json so the push waits for them. ${OWN_EXIT}`;
}

/**
 * Why `stage` may not be recorded while `batched`, the check commands called in the same batch as this `ship_stage` call, is not empty,
 * or `undefined` when it is: a check called alongside has no result yet when the stage is recorded, so it cannot show the change works.
 */
export function batchRefusal(stage: Stage, batched: string[]): string | undefined {
	if (batched.length === 0) return undefined;
	return `${stage} is not recorded: it was called in the same batch as ${batched.map(command => `\`${command}\``).join(", ")}, so no check result could count yet. Wait for each check's result, fix what fails, then call ship_stage for ${stage} on its own in the next batch.`;
}

/**
 * The directory the last passing check ran in, the one `verificationRefusal` accepts: the checkout its proof recorded, or else the one its
 * `cd` or its bash `cwd` names, resolved from the session's `cwd`; the checkout the change was verified in, which may be a worktree the session
 * never moved into. `undefined` when no check passed, or a variable names its directory.
 */
export function checkedCheckout(runs: ToolRun[], declared: string[][], cwd: string): string | undefined {
	const { check } = lastCheck(runs, declared);
	return check ? (check.checkout ?? checkDir(check.input, declared, cwd)) : undefined;
}

/**
 * The directory the check in a bash call's `input` runs in, resolved from the session's `cwd`, inside a `heavy.py` script too, which may `cd`
 * elsewhere; `undefined` when it runs none, or a variable names its directory.
 */
export function checkDir(input: Record<string, unknown>, declared: string[][], cwd: string): string | undefined {
	if (typeof input.command !== "string") return undefined;
	const from = typeof input.cwd === "string" ? resolve(cwd, input.cwd) : cwd;
	const check = located(input.command, from).findLast(({ words }) => isCheckCommand(words, declared));
	if (!check?.dir) return undefined;
	const heavy = heavyArgs(unprefixed(check.words));
	const script = heavy && heavyScript(heavy);
	return script === undefined ? check.dir : checkDir({ command: script }, declared, check.dir);
}

/** A word naming a path outside the directory its command runs in: absolute, from home, through `..`, or through a variable. */
const ELSEWHERE = /^(?:[^=]*=)?(?:\/|~|\.\.(?:\/|$))|\/\.\.(?:\/|$)|\$/;
/** The commands besides `cd` and checks a line may run and keep its check's fingerprint: ones that read their input and change no shell state. */
const PLAIN = new Set(["cd", "true", "echo", "printf", "tail", "head", "grep", "rg", "cat", "wc", "column"]);
/** An option that runs a command in, or points it at, another directory, such as `uv run --directory` or `tsc -p`. */
const DIR_OPTION = /^(?:-C|-p|--(?:cwd|dir|directory|prefix|project|manifest-path|root|rootdir|config))(?:=|$)|^-[Cp]./;

/**
 * The checkout whose content a passing check in a bash call's `input` read, for `contentFingerprint`: the one directory every check in it runs
 * in, inside `heavy.py` scripts too. `undefined`, so no fingerprint stands for the check, when the line holds any shell syntax but words,
 * quotes, `&&`, `||`, `|`, `;`, `&`, and `2>&1`, such as an expansion, a substitution, a glob, a subshell, or a redirection that writes a
 * file, a command other than a check or a `PLAIN` one, such as `source`, `eval`, `env`, or `pushd`, a variable assignment, such as
 * PYTEST_ADDOPTS, a `cd` with an option or through `..`, a `cd` in a pipeline, a check that names a path outside its directory, a response
 * file, or an option that moves it, or when the checks run in different directories outside one git checkout. `set -e` and `set -o pipefail`
 * pass; checks in two directories of one checkout fingerprint its root.
 */
export function fingerprintDir(input: Record<string, unknown>, declared: string[][], cwd: string): string | undefined {
	if (typeof input.command !== "string") return undefined;
	const plain = input.command.replace(/(?<=^|\s)[12]?>&[12](?=\s|$)/g, " ");
	// Only words of these characters reach their command as written, with no expansion, substitution, glob, or redirection; `~` stays for `~/…/heavy.py`.
	if (/[^\w \n\-./:,+=%~&|;'"]/.test(plain)) return undefined;
	// The line outside its quoted strings, the shell syntax that decides where each command runs.
	const bare = plain.replace(/'[^']*'|"[^"]*"/g, "''");
	// Each command as its unquoted words, so quoting hides neither a program nor an assignment.
	for (const words of split(input.command)) {
		if (words.some(word => /^[A-Za-z_]\w*=/.test(word))) return undefined;
		if (words[0] === "cd" && (words.length !== 2 || /^-|(?:^|\/)\.\.(?:\/|$)/.test(words[1]))) return undefined;
		if (words[0] === "set" && words.length > 1 && words.slice(1).every(word => /^(?:-e|-o|-eo|pipefail)$/.test(word))) continue;
		if (writesOutput(words) || (!PLAIN.has(words[0] ?? "") && !isCheckCommand(words, declared))) return undefined;
	}
	const from = typeof input.cwd === "string" ? resolve(cwd, input.cwd) : cwd;
	const ran = located(input.command, from);
	// Where the directory moves, only an `&&` chain makes every later command run where `located` says: a `cd` that fails, or one in a pipeline, after `||`, `;`, `&`, or on its own line, leaves the next command where it was. A pipe into `PLAIN` commands, such as `| tail -1`, moves nothing.
	if (ran.some(({ dir }) => dir !== from)) {
		if (/\|\||[;\n]|(?<!&)&(?!&)/.test(bare)) return undefined;
		if (bare.split("&&").some(link => link.includes("|") && link.split("|").some(part => /^\s*cd(?:\s|$)/.test(part)))) return undefined;
	}
	const dirs = new Set<string | undefined>();
	for (const { words, dir } of ran) {
		if (!isCheckCommand(words, declared)) continue;
		const w = unprefixed(words);
		const heavy = heavyArgs(w);
		const script = heavy && heavyScript(heavy);
		if (script !== undefined) dirs.add(dir ? fingerprintDir({ command: script }, declared, dir) : undefined);
		else dirs.add(dir && !(heavy ?? w.slice(1)).some(word => ELSEWHERE.test(word) || DIR_OPTION.test(word) || word.startsWith("@")) ? dir : undefined);
	}
	if (dirs.size === 1) return [...dirs][0];
	const roots = new Set([...dirs].map(dir => dir && gitRoot(dir)));
	return roots.size === 1 ? [...roots][0] : undefined;
}

/** The root of the git checkout holding `dir`, the nearest directory with a `.git`, or `undefined` outside any. */
function gitRoot(dir: string): string | undefined {
	for (let d = dir; ; d = dirname(d)) {
		if (existsSync(join(d, ".git"))) return d;
		if (dirname(d) === d) return undefined;
	}
}

/** One commit of the branch with the files it changes. */
export interface BranchCommit {
	sha: string;
	files: string[];
}

/** The commits of `git log --reverse --no-merges --format=%x00%h --name-only`, oldest first. */
export function parseBranchLog(stdout: string): BranchCommit[] {
	return stdout.split("\0").slice(1).map(chunk => {
		const [sha, ...files] = chunk.split("\n").map(line => line.trim()).filter(Boolean);
		return { sha, files };
	});
}

/** Whether `path` is a test file by its name or directory. */
export function isTestFile(path: string): boolean {
	return /(?:^|\/)(?:tests?|__tests__|spec)\/|[._-](?:test|spec)\.[^/]+$|(?:^|\/)test_[^/]+\.py$/.test(path);
}

/** Whether `path` is code, which a commit of a test written first leaves alone: neither a test file nor Markdown. */
const isCode = (path: string) => !isTestFile(path) && !/\.mdx?$/i.test(path);

/** The paths of `commits` that `test_first` names, or `undefined` when it names none, as when it describes the test in words. */
function namedTests(test: string, commits: BranchCommit[]): string[] | undefined {
	const named = [...new Set(commits.flatMap(commit => commit.files))].filter(path => test.includes(path));
	return named.length > 0 ? named : undefined;
}

/**
 * Why a branch with a `test_first` contract may not go on, `refused` saying what is held back, or `undefined` when it may: a commit changing only the test
 * `test_first` names, or any test file when it names no path the branch changes, must come before the first commit changing code; Markdown is not code.
 */
export function testFirstRefusal(contract: Pick<Contract, "test_first">, commits: BranchCommit[], base: string, refused = "draft_pr is not recorded", again = "record draft_pr again"): string | undefined {
	const test = contract.test_first;
	if (!test) return undefined;
	const named = namedTests(test, commits);
	const isTest = named ? (path: string) => named.includes(path) : isTestFile;
	const firstTest = commits.findIndex(commit => commit.files.some(isTest) && !commit.files.some(isCode));
	const firstCode = commits.findIndex(commit => commit.files.some(isCode));
	if (firstTest !== -1 && (firstCode === -1 || firstTest < firstCode)) return undefined;
	const tests = (named ?? [...new Set(commits.flatMap(commit => commit.files))].filter(isTestFile)).map(path => `\`${path}\``).join(", ");
	const found = firstCode === -1 || !tests
		? `no commit on this branch changes ${tests || "a test file"} on its own`
		: `${commits[firstCode].sha} changes code before any commit that changes only ${tests}`;
	return `${refused}: the contract's test_first is "${test}", but ${found}. A bug fix commits its failing test first, so the history shows the test failing before the fix. Run \`git reset --soft ${base}\`, commit only the test (\`git commit -m "<test subject>" -- <test file>\`), check that it fails, commit the rest, then ${again}.`;
}

/** An approved test: a test file and the last commit that changed it before the branch's first commit changing code. */
export interface ApprovedTest {
	path: string;
	sha: string;
}

/**
 * The tests a `test_first` contract approved on a branch: the test files of each commit before the first code commit that changes the test `test_first` names,
 * or any test file when it names no path the branch changes, as the last such commit left each; none while no commit changes code yet.
 */
export function approvedTests(contract: Pick<Contract, "test_first">, commits: BranchCommit[]): ApprovedTest[] {
	const test = contract.test_first;
	const firstCode = commits.findIndex(commit => commit.files.some(isCode));
	if (!test || firstCode === -1) return [];
	const named = namedTests(test, commits);
	const approved = new Map<string, string>();
	for (const commit of commits.slice(0, firstCode)) {
		if (named && !commit.files.some(path => named.includes(path))) continue;
		for (const path of commit.files) if (isTestFile(path) || named?.includes(path)) approved.set(path, commit.sha);
	}
	return [...approved].map(([path, sha]) => ({ path, sha }));
}

/** Why a branch may not go on, `refused` saying what is held back, while `edited`, approved tests whose content now differs from the commit that approved them, is not empty. */
export function approvedTestRefusal(edited: ApprovedTest[], refused = "draft_pr is not recorded", again = "record draft_pr again"): string | undefined {
	if (edited.length === 0) return undefined;
	const restore = edited.map(({ path, sha }) => `\`git checkout ${sha} -- ${path}\``).join(", ");
	return `${refused}: the branch changes ${list(edited.map(({ path }) => path))} after the commit that wrote it first, as the contract's test_first asks, so the test the fix is judged by is no longer the one that failed before it. A fix may not change the test that judges it. Put the test back (${restore}), commit, then ${again}. If the test itself is wrong, stop and ask the user: changing it is a new plan, reviewed apart from the fix.`;
}

/** Given a commit and paths, the paths whose content at the branch's tip differs from that commit, or `undefined` when git could not tell. */
export type ChangedSince = (sha: string, paths: string[]) => Promise<string[] | undefined>;

/**
 * Why a branch with a `test_first` contract may not go on: its commits' order, as `testFirstRefusal` decides, or an approved test changed since, as
 * `approvedTestCheck` decides.
 */
export async function testFirstCheck(contract: Pick<Contract, "test_first">, commits: BranchCommit[], base: string, changedSince: ChangedSince, refused = "draft_pr is not recorded", again = "record draft_pr again"): Promise<string | undefined> {
	return testFirstRefusal(contract, commits, base, refused, again) ?? (await approvedTestCheck(contract, commits, changedSince, refused, again));
}

/**
 * Why a branch may not go on while a later commit of its own, `commits` leaving merges out, changed an approved test and `changedSince` finds the tip's content
 * still differs from the commit that approved it; a change a merge of the base brought in is the base's, not the fix's.
 */
export async function approvedTestCheck(contract: Pick<Contract, "test_first">, commits: BranchCommit[], changedSince: ChangedSince, refused = "draft_pr is not recorded", again = "record draft_pr again"): Promise<string | undefined> {
	const bySha = new Map<string, ApprovedTest[]>();
	for (const test of approvedTests(contract, commits)) {
		const later = commits.slice(commits.findIndex(commit => commit.sha === test.sha) + 1);
		if (later.some(commit => commit.files.includes(test.path))) bySha.set(test.sha, [...(bySha.get(test.sha) ?? []), test]);
	}
	const edited: ApprovedTest[] = [];
	for (const [sha, tests] of bySha) {
		const changed = await changedSince(sha, tests.map(test => test.path));
		if (changed === undefined) return `${refused}: git could not compare the approved test ${list(tests.map(test => test.path))} with ${sha}, so a change to the test that judges the fix cannot be ruled out. Fix the checkout's git state, then ${again}.`;
		edited.push(...tests.filter(test => changed.includes(test.path)));
	}
	return approvedTestRefusal(edited, refused, again);
}

/** Lockfiles and generated files, which a change rewrites as a side effect of the files it plans. */
const SIDE_EFFECT_FILE = /(?:^|\/)(?:bun\.lockb?|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|uv\.lock|poetry\.lock|Pipfile\.lock|Cargo\.lock|go\.sum|Gemfile\.lock|composer\.lock)$|(?:^|\/)(?:__generated__|generated|__snapshots__)\/|\.(?:generated|gen)\.[^/]+$|\.snap$/;

/** Whether `path` is `entry`, lies under the directory `entry`, or matches `entry` as a glob, where `**` spans directories and `*` and `?` do not. */
export function inScope(path: string, entry: string): boolean {
	const glob = entry.trim().replace(/^\.\//, "").replace(/\/+$/, "");
	const pattern = glob.replace(/\*\*\/|\*\*|\*|\?|[.+^${}()|[\]\\]/g, token => ({ "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*", "?": "[^/]" })[token] ?? `\\${token}`);
	return new RegExp(`^${pattern}(?:/.*)?$`).test(path);
}

/** The files of `changed` outside `contract`'s files_to_change, apart from lockfiles and generated files; none when a constraint names `scope-change`. */
export function strayFiles(contract: Contract, changed: string[]): string[] {
	if (contract.constraints.some(constraint => /scope-change/i.test(constraint))) return [];
	return changed.filter(path => !SIDE_EFFECT_FILE.test(path) && !contract.files_to_change.some(entry => inScope(path, entry)));
}

/** The files that hold or list the checks judging a branch in any repository: the landing checks, the map from CI checks to local commands, and the list of the rest. */
export const PROOF_CONFIG = [".omp/land.json", ".omp/ci-local.json", ".omp/proof-paths"] as const;
/** A word naming a script a command runs, such as `scripts/check-test-edits.ts` in `bun scripts/check-test-edits.ts`. */
const SCRIPT_WORD = /\.(?:[cm]?[jt]sx?|py|sh|bash|rb|pl)$/;

/**
 * The files of `changed` that judge the branch, with `read` returning the text of a `PROOF_CONFIG` file as the branch's base has it: a `PROOF_CONFIG` file, a script
 * a command of `.omp/land.json` or `.omp/ci-local.json` runs, such as `scripts/check-test-edits.ts`, or a file a glob of `.omp/proof-paths` matches, read like
 * `.omp/ui-paths`, one glob a line, where `#` starts a comment.
 */
export function proofFilesOf(changed: string[], read: (path: string) => string | undefined): string[] {
	const run = [...landCommands(read(".omp/land.json"), ["setup", "checks"]), ...commandEntries(read(".omp/ci-local.json")).flatMap(([, command]) => mappedCommands(command))];
	const scripts = new Set(run.flatMap(line => commands(line).flat()).filter(word => SCRIPT_WORD.test(word)).map(word => word.replace(/^\.\//, "")));
	const listed = globsOf(read(".omp/proof-paths") ?? "");
	return changed.filter(path => (PROOF_CONFIG as readonly string[]).includes(path) || scripts.has(path) || listed.some(glob => glob.match(path)));
}

/** The globs of a paths file: one per line, where `#` starts a comment and blank lines are ignored. */
export function globsOf(paths: string): Bun.Glob[] {
	return paths.split("\n").map(line => line.replace(/#.*/, "").trim()).filter(Boolean).map(glob => new Bun.Glob(glob));
}

/**
 * Why a branch may not go on, `refused` saying what is held back, when it changes `proof`, the files of `changed` that judge it, together with code: a change may not alter
 * the checks that judge it, so those files land first on a branch of their own, which changes nothing else but tests, docs, lockfiles, and generated files.
 */
export function proofMixRefusal(refused: string, changed: string[], proof: string[]): string | undefined {
	if (proof.length === 0) return undefined;
	const code = changed.filter(path => isCode(path) && !SIDE_EFFECT_FILE.test(path) && !proof.includes(path));
	if (code.length === 0) return undefined;
	const shown = code.length > 5 ? `${list(code.slice(0, 5))} and ${code.length - 5} more` : list(code);
	return `${refused}: the branch changes ${list(proof)}, which hold or run the checks that judge it, together with ${shown}. A change may not alter the checks that judge it. Undo the changes to ${list(proof)} on this branch, against its base, and land them first on a branch of their own that changes nothing else but their tests and docs, so they get their own review; then try again.`;
}

/**
 * The contract the ship states of `entries`, a session branch, record, or `undefined` when none records one: its `test_first` is the last one any of them named,
 * so neither a stopped run nor a contract recorded again without a test_first drops the test a fix was approved against.
 */
export function shipContract(entries: readonly { type: string; customType?: string; data?: unknown }[]): Pick<Contract, "test_first"> | undefined {
	let contract: Pick<Contract, "test_first"> | undefined;
	for (const entry of entries) {
		if (entry.type !== "custom" || entry.customType !== STATE_ENTRY) continue;
		const recorded = (entry.data as { contract?: { test_first?: unknown } } | undefined)?.contract;
		if (recorded) contract = { test_first: typeof recorded.test_first === "string" && recorded.test_first ? recorded.test_first : (contract?.test_first ?? null) };
	}
	return contract;
}

/** The refs a branch's base may be found at, in order: an open PR's base branch first, so a stacked PR is checked against its parent branch, then the default branch. */
export function baseRefs(prBase: string | undefined): string[] {
	const defaults = ["origin/HEAD", "origin/main", "origin/master", "main", "master"];
	return prBase ? [`origin/${prBase}`, prBase, ...defaults] : defaults;
}

/** Why `stage` may not be recorded for a branch changing `changed` against `base`, or `undefined` when every file is one the contract plans. */
export function scopeRefusal(stage: Stage, contract: Contract, changed: string[], base: string): string | undefined {
	const stray = strayFiles(contract, changed);
	if (stray.length === 0) return undefined;
	return `${stage} is not recorded: the branch changes ${stray.map(path => `\`${path}\``).join(", ")} against ${base}, outside the contract's files_to_change. Take them out of the branch, undoing each one's changes against ${base} and deleting the ones it adds, then commit; or, when the change needs them, record the contract again with ship_stage({contract}), listing them or a glob that covers them in files_to_change, or adding a constraint \`scope-change: <why the change grew>\`. Then record ${stage} again.`;
}

/** `rejected` with `approach` appended, unless it already holds it, ignoring case and spacing. */
export function withRejected(rejected: string[] | undefined, approach: string): string[] {
	const key = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
	const list = rejected ?? [];
	return list.some(entry => key(entry) === key(approach)) ? list : [...list, approach.trim()];
}

/** The contract and the rejected approaches as the agent reads them, or `undefined` when the run recorded neither. */
export function planBrief(s: Pick<ShipState, "contract" | "rejected">): string | undefined {
	const lines: string[] = [];
	const list = (label: string, items: string[]) => {
		if (items.length > 0) lines.push(`${label}:`, ...items.map(item => `- ${item}`));
	};
	if (s.contract) {
		lines.push(`Contract goal: ${s.contract.goal}`);
		list("Constraints", s.contract.constraints);
		list("Files to change", s.contract.files_to_change);
		lines.push(`Test first: ${s.contract.test_first ?? "none"}`);
		list("Done when", s.contract.done_when);
	}
	list("Rejected approaches, never to propose again", s.rejected ?? []);
	return lines.length > 0 ? lines.join("\n") : undefined;
}
