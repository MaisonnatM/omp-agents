/** The checks a bash call runs, and what each run showed: its own exit code, not the line's. */
import { commands, located, type Parsed, parse, positionals, program } from "../shell/commands";
import { decidesExit, isCheckCommand } from "../ship/checks";
import { isTestFile } from "../ship/test-first";

/** `busy` is a wait for capacity, `unavailable` a check that could not start, and `unknown` one whose exit code the call hides. */
export type Status = "green" | "red" | "unavailable" | "busy" | "unknown";

/** One run of a check, or a result the user reports for it. */
export interface Run {
	/** The command's words, wrappers such as `heavy.py` included. */
	words: string[];
	/** The checkout it ran in, unset when a variable names its directory. */
	root?: string;
	/** The checkout's content while it ran, unset when it changed meanwhile, so the run proves nothing about the files. */
	fingerprint?: string;
	status: Status;
	/** A failure's text without what changes from one run to the next. */
	signature?: string;
}

/** What omp reports of a bash call: the exit code of the line, that of each command when it traced them, and the output. */
export interface Outcome {
	exit?: number;
	trace?: Trace;
	text: string;
}

/** The part read here of the shell trace omp puts in a bash result's `details.trace`; offsets are in bytes. */
export interface Trace {
	script: string;
	units: { at: number; nodes: { k: string; lo: number; hi: number; state?: string; runs?: number; st?: number }[] }[];
}

/** `EX_TEMPFAIL`: the command asks to be tried again later, as a full queue does. */
const CAPACITY = 75;
const MISSING_SCRIPT = /^\W*(?:error: |npm (?:ERR!|error) )?(?:Script not found|Missing script)/im;

/** An option that moves a check to another directory, such as `--cwd`. */
const MOVES = /^(?:-C|--(?:cwd|dir|directory|prefix|root))(?:=|$)/;
/** A word before the program a command runs: a launcher, its options and delay, or a `NAME=value` setting. */
const LAUNCHER = /^(?:time|nice|nohup|command|exec|timeout|(?:\S*\/)?python3?|\d+[smh]?|-\S+|[A-Za-z_]\w*=.*)$/;

/** The script `words` hand to a shell, as `sh -c '…'`, `heavy.py '…'`, and `heavy.py sh -c '…'` do. */
export function scriptOf(words: string[]): string | undefined {
	const { words: past } = program(words);
	const [run = "", ...args] = past.slice(past.findIndex(word => !LAUNCHER.test(word)));
	if (run.endsWith("heavy.py")) {
		const alone = positionals(args);
		return alone.length === 1 && !args.some(arg => arg.startsWith("-")) ? alone[0] : scriptOf(args);
	}
	const flag = /(?:^|\/)(?:ba|da|z)?sh$/.test(run) ? args.findIndex(arg => /^-\w*c\w*$/.test(arg)) : -1;
	return flag === -1 ? undefined : args[flag + 1];
}

/** The checks `line` runs from `cwd`, those of the scripts it hands to a shell included, each with its directory, `null` when the line does not say it; `known` holds commands that count as checks here. */
export function checksIn(line: string, cwd: string | null, known: string[][]): { words: string[]; dir: string | null }[] {
	return located(line, cwd).flatMap(({ words, dir }) => {
		const script = scriptOf(words);
		// `located` gives the commands of a bare `sh -c` itself.
		if (script !== undefined) return /^(?:ba|z)?sh$/.test(words[0]) ? [] : checksIn(script, dir, known);
		if (!isCheckCommand(words, known) || words.some(word => word === "--help" || word === "--version")) return [];
		return [{ words, dir: words.some(word => MOVES.test(word)) ? null : dir }];
	});
}

/** An option that runs only some of a check's cases. */
const FILTER = /^(?:-[tkgm]|--(?:test-name-pattern|testNamePattern|testPathPatterns?|filter|grep|only\w*|changed|related|shard|project|package|exclude|ignore)(?:=.*)?)$/;

/** Whether `ran`, a run that starts with the words of `want`, checks less than `want`, by a file or a filter; a further test file only adds to a `want` that names one. */
export function narrows(ran: string[], want: string[]): boolean {
	const extra = ran.slice(want.length);
	return extra.some(word => FILTER.test(word)) || (!want.some(isTestFile) && positionals(extra).some(word => !/^\d+$/.test(word)));
}

/** What the run of `words` in `line` showed, or `undefined` when it never ran. */
export function readRun(line: string, words: string[], outcome: Outcome): Pick<Run, "status" | "signature"> | undefined {
	const code = exitOf(line, words, outcome);
	if (code === "skipped") return undefined;
	if (code === undefined) return { status: "unknown" };
	if (code === 0) return { status: "green" };
	if (code === CAPACITY) return { status: "busy" };
	if (code === 126 || code === 127 || MISSING_SCRIPT.test(outcome.text)) return { status: "unavailable" };
	return { status: "red", signature: signatureOf(outcome.text) };
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((word, i) => word === b[i]);
const runs = (command: Parsed, words: string[]) => same(program(command.words).words, words);

/** What may skip the commands after it in a script, or replace their exit code. */
const SKIPS = /\|\||(?:^|[;&|({\s])(?:trap|if|case|for|while|until|exit)\b/;

/** The exit code of `words` in `line`, `"skipped"` when it never ran, and `undefined` when the call hides it. */
function exitOf(line: string, words: string[], outcome: Outcome): number | "skipped" | undefined {
	const parsed = parse(line);
	const at = parsed.findIndex(command => runs(command, words));
	const holder = at === -1 ? parsed.find(command => checksIn(scriptOf(command.words) ?? "", null, [words]).some(check => same(check.words, words))) : parsed[at];
	// A line goes on without a check it sends to the background, so nothing it shows is the check's result.
	if (holder && /^\s*&(?![&>])/.test(line.slice(holder.end))) return undefined;
	if (holder && at === -1) {
		const script = scriptOf(holder.words)!;
		// omp traces no command of a script, so nothing tells whether one that may be skipped ran.
		if (SKIPS.test(script.slice(0, parse(script).find(command => runs(command, words))?.end))) return undefined;
		// The script ends with the exit code of the command that runs it, and may hide the check's own as any line may.
		const exit = exitOf(line, program(holder.words).words, outcome);
		return exit === "skipped" ? exit : exitOf(script, words, { exit, text: outcome.text });
	}
	const echo = holder && /^\s*(?:;|\n|&&|\|\|)/.test(line.slice(holder.end)) ? parsed[at + 1]?.words : undefined;
	return (outcome.trace && tracedExit(outcome.trace, words)) ?? (echo && echoedExit(echo, outcome.text)) ?? lineExit(line, words, outcome.exit);
}

function tracedExit(trace: Trace, words: string[]): number | "skipped" | undefined {
	const script = Buffer.from(trace.script);
	const node = trace.units
		.flatMap(unit => unit.nodes.filter(({ k }) => k === "simple").map(simple => ({ ...simple, text: script.subarray(unit.at + simple.lo, unit.at + simple.hi).toString() })))
		.findLast(({ text }) => commands(text).some(command => same(command, words)));
	if (!node) return undefined;
	return node.state === "skipped" || node.runs === 0 ? "skipped" : node.st;
}

/** The exit code that `next`, the command right after the check, prints, as `check; echo "exit=$?"` does, read back from the output. */
function echoedExit(next: string[], text: string): number | undefined {
	if (next[0] !== "echo") return undefined;
	const [before, after, ...rest] = next.slice(1).join(" ").split("$?");
	if (before === undefined || after === undefined || rest.length > 0 || /[$`\\]/.test(before + after)) return undefined;
	const lines = text.split("\n").map(shownLine => shownLine.trim());
	const found = lines.findLast(shownLine => shownLine.startsWith(before) && shownLine.endsWith(after) && /^\d{1,3}$/.test(shownLine.slice(before.length, shownLine.length - after.length)));
	return found === undefined ? undefined : Number(found.slice(before.length, found.length - after.length));
}

function lineExit(line: string, words: string[], exit: number | undefined): number | undefined {
	return parse(line).some(command => runs(command, words) && decidesExit(line, command.end)) ? exit : undefined;
}

/** `text`'s failure lines, or its last ones, without colors, durations, times, line numbers, hashes, and temporary paths. */
export function signatureOf(text: string): string {
	const lines = text
		.replace(/\u001b\[[\d;]*m/g, "")
		.replace(/(?:\/private)?(?:\/var\/folders|\/tmp)\/[^\s:)'"]+/g, "TMP")
		.replace(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?\b/g, "TIME")
		.replace(/\b\d+(?:\.\d+)?\s?(?:ms|s|m)\b/g, "TIME")
		.replace(/:\d+(?::\d+)?\b/g, ":N")
		.replace(/\b(?:0x)?[0-9a-f]{7,}\b/gi, "HASH")
		.split("\n").map(line => line.trim()).filter(Boolean);
	const failing = lines.filter(line => /error|fail|✗|✘|×|expected|received|assert|échec|rouge/i.test(line));
	return (failing.length > 0 ? failing.slice(0, 20) : lines.slice(-10)).join("\n");
}
