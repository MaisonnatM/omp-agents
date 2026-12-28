import { globSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

/**
 * The commands of a bash line, each as its words: split on `&&`, `||`, `;`, `|`, `&`, parentheses, and newlines outside quotes,
 * with quotes removed and leading `NAME=value` assignments and `env` prefixes dropped, so `cd x && gh pr ready 4` is two commands,
 * `env -u GITHUB_TOKEN gh pr ready 4` runs `gh pr ready 4`, and `rg "gh pr ready" f` is one `rg`.
 */
export function commands(line: string): string[][] {
	return split(line).flatMap(w => {
		const { words } = program(w);
		return words.length > 0 ? [words] : [];
	});
}

/** The program a command's words run, past `NAME=value` assignments and `env` prefixes, and each directory an `env -C` there changes to, in order. */
export function program(w: string[]): { words: string[]; chdir: string[] } {
	const chdir: string[] = [];
	let i = 0;
	for (;;) {
		if (/^[A-Za-z_]\w*=/.test(w[i] ?? "")) {
			i++;
		} else if (w[i] === "env") {
			for (i++; w[i]?.startsWith("-"); i++) {
				const flag = w[i];
				const dir = flag.match(/^(?:--chdir=|-C)(.+)$/)?.[1];
				if (dir !== undefined) chdir.push(dir);
				// `-u`, `-C`, and `-P` take the next word as their operand.
				else if (/^(-[uCP]|--unset|--chdir)$/.test(flag)) {
					i++;
					if (flag === "-C" || flag === "--chdir") chdir.push(w[i] ?? "");
				}
			}
		} else {
			break;
		}
	}
	return { words: w.slice(i), chdir };
}

/**
 * Words that run the command after their own flags and `NAME=value` settings: wrapper commands, and the shell keywords a
 * command follows, such as `then` and `do`; `program` reads `env`, whose `-C` changes directory.
 */
const WRAPPERS: Record<string, true> = {
	builtin: true, command: true, exec: true, nice: true, nohup: true, sudo: true, time: true,
	"!": true, "{": true, do: true, elif: true, else: true, if: true, then: true, until: true, while: true,
};
const SHELLS: Record<string, true> = { bash: true, sh: true, zsh: true };

/** A command of a bash line with the directory it runs in, `null` when a variable, a command substitution, or `cd -` names it. */
export interface Located {
	words: string[];
	dir: string | null;
}

const WINDOWS = process.platform === "win32";

/** Where a variable that `NAME=$(mktemp ...)` alone assigns points: a fresh directory outside every checkout. */
const SCRATCH = join(tmpdir(), "mktemp");

/** The variables of a bash line that only `NAME=$(mktemp ...)` assigns, which name a fresh directory outside every checkout. */
function scratchNames(line: string): Set<string> {
	const names = new Set<string>();
	for (const [, name] of line.matchAll(/(?:^|[\s;&|(])([A-Za-z_]\w*)=\$\(mktemp\b[^)]*\)/g)) if (name) names.add(name);
	for (const name of names) if ((line.match(new RegExp(`(?:^|[\\s;&|(])${name}=`, "g")) ?? []).length !== 1) names.delete(name);
	return names;
}

/** The commands of a bash line run from `cwd`, past wrappers such as `nohup`, each with its directory, following `cd`, `pushd`, `popd`, `env -C`, and into `bash -c` scripts; a variable only `$(mktemp)` assigns reads as a directory outside every checkout. */
export function located(line: string, cwd: string | null): Located[] {
	const out: Located[] = [];
	let dir = cwd;
	const scratch = scratchNames(line);
	const unscratch = (word: string) => word.replace(/\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g, (whole, braced, bare) => (scratch.has(braced ?? bare) ? SCRATCH : whole));
	for (let words of split(line)) {
		if (scratch.size > 0) words = words.map(unscratch);
		// The directory this command alone runs in, after any `env -C`.
		let here = dir;
		for (;;) {
			const run = program(words);
			for (const to of run.chdir) here = within(here, to);
			words = run.words;
			if (words[0] === undefined || !Object.hasOwn(WRAPPERS, words[0])) break;
			let k = 1;
			while (k < words.length && (words[k].startsWith("-") || /^[A-Za-z_]\w*=/.test(words[k]))) k++;
			words = words.slice(k);
		}
		const [tool, ...rest] = words;
		if (tool === undefined) continue;
		if (tool === "cd" || tool === "pushd") {
			const [to] = positionals(rest);
			dir = to === "-" || (tool === "pushd" && to === undefined) ? null : within(dir, to);
		} else if (tool === "popd") {
			dir = null;
		} else if (Object.hasOwn(SHELLS, tool)) {
			const flag = rest.findIndex(a => /^-\w*c\w*$/.test(a));
			if (flag !== -1 && rest[flag + 1] !== undefined) out.push(...located(rest[flag + 1], here));
		}
		out.push({ words, dir: here });
	}
	return out;
}

/** A command's positional words: not flags, and not redirections such as `>/dev/null`, `2>&1`, or a bare `>` and its target. */
export function positionals(args: string[]): string[] {
	const out: string[] = [];
	for (let i = 0; i < args.length; i++) {
		const redirect = args[i].match(/^(?:\d*|&)(?:>>|>&|<&|>|<)(.*)$/);
		if (redirect) {
			if (!redirect[1]) i++;
		} else if (args[i] === "-" || !args[i].startsWith("-")) {
			out.push(args[i]);
		}
	}
	return out;
}

/** `path`, which defaults to home, resolved from `dir` with `~` and `$HOME` expanded; `null` when another variable, a command substitution, or an unknown `dir` decides it. */
export function within(dir: string | null, path: string | undefined): string | null {
	const home = process.env.HOME ?? (WINDOWS ? homedir() : "");
	const expanded = (path ?? home).replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/, home);
	if (/[$`]/.test(expanded)) return null;
	// Git Bash writes drive C as `/c` as well as `C:/`; the checkouts it is compared with are `C:\\` paths.
	if (WINDOWS && isAbsolute(expanded)) return resolve(expanded.replace(/^\/([a-z])(?=\/|$)/i, "$1:/")).replace(/^[a-z]:/, drive => drive.toUpperCase());
	if (isAbsolute(expanded)) return expanded;
	return dir === null ? null : resolve(dir, expanded);
}

/** A bash line's commands as their words, split and unquoted as `commands` does, with nothing dropped. */
export function split(line: string): string[][] {
	return parse(line).map(command => command.words);
}

/** A command of a bash line; `piped` when a `|` sends its output into the next command; `end`, the index in the line of the separator that ends it, or the line's length. */
export interface Parsed {
	words: string[];
	piped: boolean;
	end: number;
}

/** A bash line's commands, split and unquoted as `split` does, each marked when its output goes into a pipe. */
export function parse(line: string): Parsed[] {
	const out: Parsed[] = [];
	let words: string[] = [];
	let word: string | undefined;
	const endWord = () => {
		if (word !== undefined) words.push(word);
		word = undefined;
	};
	const endCommand = (piped: boolean, end: number) => {
		endWord();
		if (words.length > 0) out.push({ words, piped, end });
		words = [];
	};
	for (let i = 0; i < line.length; i++) {
		const c = line[i];
		if (c === "'") {
			const end = line.indexOf("'", i + 1);
			const stop = end < 0 ? line.length : end;
			word = (word ?? "") + line.slice(i + 1, stop);
			i = stop;
		} else if (c === '"') {
			word ??= "";
			for (i++; i < line.length && line[i] !== '"'; i++) {
				if (line[i] === "\\" && '"\\$`'.includes(line[i + 1] ?? "")) i++;
				word += line[i];
			}
		} else if (c === "\\") {
			i++;
			if (i < line.length && line[i] !== "\n") word = (word ?? "") + line[i];
		} else if (c === " " || c === "\t") {
			endWord();
		} else if (c === "&" && (line[i - 1] === ">" || line[i - 1] === "<" || line[i + 1] === ">")) {
			// The `&` of a redirection such as `2>&1` or `&>file`.
			word = (word ?? "") + c;
		} else if ("&|;()\n".includes(c)) {
			// A lone `|` pipes; `||` runs the next command only on failure.
			endCommand(c === "|" && line[i + 1] !== "|" && line[i - 1] !== "|", i);
		} else {
			word = (word ?? "") + c;
		}
	}
	endCommand(false, line.length);
	return out;
}

/** A word bash leaves as it is: no quotes, variables, globs, or substitutions. */
const LITERAL = /^[\w@%+=:,./~-]+$/;

/** `text` with each `$name` and `${name}` replaced by `value`. */
export function substitute(text: string, name: string, value: string): string {
	return text.replace(new RegExp(`\\$(?:\\{${name}\\}|${name}(?!\\w))`, "g"), () => value);
}

/** A `NAME=value` assignment of a literal value at the start of a command. */
const ASSIGNMENT = /(^|[;&|(\n]\s*|\b(?:do|then|else)\s+)([A-Za-z_]\w*)=([\w@%+=:,./~-]+)(?=$|[\s;&|)])/g;

/** A full path with `*` globs and nothing else bash expands, `~/` aside. */
const GLOB = /^~?\/(?!.*\*\*)[\w@%+=:,./*-]+$/;
/** The most paths a loop's glob is written out to. */
const GLOB_LIMIT = 100;

/** The values a word of a loop's list gives: the word when literal, the paths a full glob matches now, or the glob itself when it matches none, as bash leaves it; `undefined` for any other word. */
function loopValues(word: string): string[] | undefined {
	if (LITERAL.test(word)) return [word];
	if (!GLOB.test(word)) return undefined;
	try {
		const paths = globSync(word.replace(/^~/, process.env.HOME ?? homedir()));
		if (paths.length === 0) return [word];
		return paths.length <= GLOB_LIMIT && paths.every(path => LITERAL.test(path)) ? paths : undefined;
	} catch {
		return undefined;
	}
}

/** The start of a loop, up to its `do`: its variable and its list. */
const LOOP = /\bfor\s+([A-Za-z_]\w*)\s+in\s+([^;\n]*?)\s*[;\n]\s*do\b/g;
/** The longest line loops are written out to; past it the rest stay loops. */
const UNROLLED_LIMIT = 100_000;

/** The body of a loop at the start of `text`, up to the `done` that closes it rather than a nested loop's. */
function loopBody(text: string): string | undefined {
	let depth = 1;
	for (const { index, 1: word } of text.matchAll(/(?<=[;&\n]\s*)(do|done)\b/g)) {
		depth += word === "do" ? 1 : -1;
		if (depth === 0) return text.slice(0, index);
	}
}

/** `line` with each loop whose list `loopValues` reads written out once per value, outer loops first; a loop that a nested one of the same variable would confuse stays. */
function unrolled(line: string): string {
	let out = line;
	for (let from = 0; out.length < UNROLLED_LIMIT; ) {
		LOOP.lastIndex = from;
		const match = LOOP.exec(out);
		if (!match) break;
		const [head, name = "", list = ""] = match;
		const start = match.index + head.length;
		const body = loopBody(out.slice(start));
		const values = list.trim().split(/\s+/).map(loopValues);
		if (body === undefined || values.includes(undefined) || new RegExp(`\\bfor\\s+${name}\\s+in\\b`).test(body)) {
			from = start;
			continue;
		}
		const copies = values.flatMap(paths => (paths ?? []).map(value => substitute(body, name, value))).join("; ");
		out = out.slice(0, match.index) + copies + out.slice(start + body.length + "done".length);
		from = match.index;
	}
	return out;
}

/**
 * `line` with each `for NAME in WORDS; do BODY; done` over literal words or full globs written out once per value, and each
 * `$NAME` that a literal `NAME=value` assigns before it replaced by that value, so `for b in x y; do cd ~/wt/$b && git pull; done`
 * and `W=~/wt/x; git -C $W pull` name their directories.
 */
export function expandLiterals(line: string): string {
	let out = unrolled(line);
	for (let from = 0; ; ) {
		ASSIGNMENT.lastIndex = from;
		const match = ASSIGNMENT.exec(out);
		if (!match) break;
		const [whole, , name, value] = match;
		const end = match.index + whole.length;
		const rest = out.slice(end);
		// A later assignment of the same name ends this value's reach.
		const reassigned = rest.search(new RegExp(`(?:^|[\\s;&|(])${name}=`));
		const reach = reassigned === -1 ? rest.length : reassigned;
		out = out.slice(0, end) + substitute(rest.slice(0, reach), name!, value!) + rest.slice(reach);
		from = end;
	}
	return out;
}
