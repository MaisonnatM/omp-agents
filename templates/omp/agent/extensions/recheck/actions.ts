/** Which tool calls act beyond the checkout's files: a commit, a push, a landing, a pull request, or a write on another machine. */
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { gitCommand } from "../bash-guard/rules";
import { located, positionals, program } from "../shell/commands";
import { isCheckCommand, unwrappedCheck } from "../ship/checks";
import type { Action } from "./request";

/** The git commands that write a branch's history. */
const HISTORY = /^(?:commit|commit-tree|merge|rebase|cherry-pick|revert|am|update-ref)$/;
const GH_READS = /^(?:view|list|diff|checks|status|watch|download|browse|clone)$/;
const WRITE_VERB = /(?:^|[_.-])(?:create|update|delete|send|post|add|remove|save|write|comment|merge|submit|upload|reply|publish)/i;

/** The action the command of `words` takes, if any. */
function commandAction(words: string[]): Action | undefined {
	const [tool, ...args] = words;
	const git = gitCommand(words, null);
	if (git?.sub === "push") return "push";
	if (git?.sub && (HISTORY.test(git.sub) || (git.sub === "tag" && git.args.some(arg => !arg.startsWith("-"))))) return "commit";
	if (tool && /^(?:make|just|task|rake|bun|npm|pnpm|yarn|cargo)$/.test(tool) && positionals(args).some(arg => /^(?:deploy|publish|release|push|land)(?:$|[:_-])/.test(arg))) return "remote";
	if (tool === "gh") {
		const [group = "", sub = ""] = positionals(args.filter((_, i) => !/^(?:-R|--repo)$/.test(args[i - 1] ?? "")));
		if (group === "pr" && sub === "merge") return "land";
		if (group === "pr" && (sub === "create" || sub === "ready")) return "pr";
		if (group === "api") return args.some((arg, i) => /^(?:-[fF]|--(?:raw-)?field|--input)/.test(arg) || (/^(?:-X|--method)$/.test(arg) ? args[i + 1] !== "GET" : /^(?:-X|--method=)(?!GET)./.test(arg))) ? "remote" : undefined;
		return sub && !/^(?:auth|search|config)$/.test(group) && !GH_READS.test(sub) ? "remote" : undefined;
	}
	if (tool === "curl") {
		const writes = args.some((arg, i) => /^(?:-[dFT]|--(?:data|form|json|upload-file))/.test(arg) || (/^(?:-X|--request)$/.test(arg) ? !/^(?:GET|HEAD)$/.test(args[i + 1] ?? "") : /^-X(?!GET|HEAD)./.test(arg)));
		return writes && !args.some(arg => /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\])(?:[:/]|$)/.test(arg)) ? "remote" : undefined;
	}
	if (/^(?:npm|pnpm|yarn|bun|cargo)$/.test(tool ?? "") && args[0] === "publish") return "remote";
	if (tool === "ssh" || tool === "scp" || (tool === "rsync" && args.some(arg => /^[\w.@-]+:/.test(arg)))) return "remote";
	return tool?.startsWith("mcp-") && args.some(arg => WRITE_VERB.test(arg)) ? "remote" : undefined;
}

/** The code of an `eval` cell that acts beyond the files, through the commit helper, git, gh, a session tool, or a service's namespace. */
const EVAL_ACTIONS: [RegExp, Action][] = [
	[/\btool\.land\b/, "land"],
	[/\bgh["',\s]+pr["',\s]+merge\b/, "land"],
	[/\bgh["',\s]+pr["',\s]+(?:create|ready)\b|\btool\.ship_stage\b/, "pr"],
	[/\bgit\b[^\n;]*?["',\s]push\b/, "push"],
	[/\bcommit\.draft\b|\bgit\b[^\n;]*?["',\s](?:commit|merge|rebase|cherry-pick|revert|am)\b/, "commit"],
	[/\btool\.pr_description\b|\bgh["',\s]+(?:issue|release|pr)["',\s]+(?:create|comment|edit|close|review)\b/, "remote"],
	[/\b(?:slack|linear|notion|sentry|datadog)\.\w*(?:create|update|delete|send|post|add|remove|save|comment)\w*\s*\(/i, "remote"],
	[/\b(?:requests|httpx|axios)\.(?:post|put|patch|delete)\b|\bmethod["']?\s*[:=]\s*["'](?:POST|PUT|PATCH|DELETE)\b/i, "remote"],
];
/** A program that runs code, from an argument, a heredoc, or a file; one named by its path may be such a file itself. */
const INTERPRETER = /^(?:python[\d.]*|node|bun|deno|perl|ruby|osascript|(?:ba|da|z)?sh|source|\.)$|\//;
/** Code that starts another program. */
const SPAWNS = /\b(?:subprocess|spawn\w*|exec\w*|system|popen|sh|bash)\b|Bun\.\$/i;

const inCode = (code: string) => EVAL_ACTIONS.filter(([pattern]) => pattern.test(code)).map(([, action]) => action);

/** The actions of the script that `word` names from `dir`; none when it names no file. */
function inScript(word: string, dir: string): Action[] {
	const path = resolve(dir, word.replace(/^~(?=\/)/, homedir()));
	if (!existsSync(path) || !statSync(path).isFile()) return [];
	const text = readFileSync(path, "utf8");
	const shell = /\.(?:ba|z)?sh$/.test(path) || /^#!.*sh\b/.test(text);
	return [...inCode(text), ...(shell ? located(text, null).flatMap(({ words }) => commandAction(program(words).words) ?? []) : [])];
}

/** The actions beyond the files that the call of `name` with `input` takes from `cwd`, in the scripts it runs included. */
export function actionsOf(name: string, input: Record<string, unknown>, cwd: string): Action[] {
	if (name === "bash" && typeof input.command === "string") {
		const line = input.command;
		const from = typeof input.cwd === "string" ? resolve(cwd, input.cwd) : cwd;
		const ran = located(line, from).map(({ words, dir }) => ({ words: program(words).words, dir: dir ?? from }));
		const code = ran.filter(({ words }) => INTERPRETER.test(words[0] ?? "") && !isCheckCommand(unwrappedCheck(words), []));
		return [...ran.flatMap(({ words }) => commandAction(words) ?? []), ...(code.length > 0 ? inCode(line) : []), ...code.flatMap(({ words, dir }) => words.flatMap(word => inScript(word, dir)))];
	}
	if (name === "eval" && typeof input.code === "string") {
		const named = SPAWNS.test(input.code) ? input.code.split(/["'`\s,()[\]{}]+/).filter(Boolean) : [];
		return [...inCode(input.code), ...named.flatMap(word => inScript(word, cwd))];
	}
	if (name === "land") return ["land"];
	if (name === "ship_stage") return ["pr"];
	if (name === "pr_description") return (input.change as { kind?: string } | undefined)?.kind === "read" ? [] : ["remote"];
	return name.startsWith("mcp__") && WRITE_VERB.test(name.replace(/^mcp__\w+?__?/, "_")) ? ["remote"] : [];
}
