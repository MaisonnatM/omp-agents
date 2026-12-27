/**
 * Holds the session that writes the morning brief until its reply is a brief that passed {@link refusals}, so the user
 * never reads one that did not. Until then the session can only read this computer, and write in the brief's own folder,
 * since that folder holds an employer's private work that must stay here.
 */
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { parseDraft, refusals, render } from "./brief";
import { BRIEFS_DIR, type Facts, parseFacts, readJson, saveState } from "./facts";

/** How often the gate sends a reply back before it gives the morning up; omp itself stops after eight. */
const MAX_RETURNS = 5;
const GIVEN_UP = "Pas de point ce matin : il n’a pas passé son contrôle. Le prochain reprendra tout depuis le dernier point envoyé.";
/** Written once a brief is sent or given up, which lifts the gate for the rest of the session. */
const OUTCOME = "outcome.json";

/** The folder of the brief a session's first prompt asks for, or `null` when it asks for none. */
export function briefDirIn(prompt: string, briefs = BRIEFS_DIR): string | null {
	const dir = /^morning-brief: (.+)$/m.exec(prompt)?.[1]?.trim();
	return dir !== undefined && resolve(dir).startsWith(briefs + sep) && existsSync(join(dir, "facts.json")) ? resolve(dir) : null;
}

/** `text` without what retyping it changes: the shape of its apostrophes and spaces. */
const plain = (text: string): string => text.normalize("NFC").replace(/[’ʼ]/g, "'").replace(/[^\S\n]+/g, " ").trim();

export const settled = (dir: string): boolean => existsSync(join(dir, OUTCOME));

/** The brief of `dir` as it may be sent, or why it may not. */
export function checked(dir: string): { text: string; facts: Facts } | { faults: string[] } {
	const facts = parseFacts(readJson(join(dir, "facts.json")));
	if (!facts) return { faults: [`${dir}/facts.json is missing or unreadable`] };
	const draft = parseDraft(readJson(join(dir, "draft.json")));
	if (!draft) return { faults: [`${dir}/draft.json is missing, is not JSON, or lacks a field; each choice needs its choice and its effect, each question its silence, each line its sources`] };
	const faults = refusals(draft, facts);
	return faults.length > 0 ? { faults } : { text: render(draft, facts), facts };
}

const READERS = ["read", "grep", "glob", "wait", "todo"];
/** An address outside this computer, which `read` and `grep` would fetch, or hand to an MCP server when it is `name:rest`. */
const REMOTE = /(?:^|[\s;,"'`@<(\[{])(?!(?:session|history|git|local|skill):\/\/)(?:www\.|[a-z][\w+.-]*:(?![-\d]|raw\b|$))|(?!(?:session|history|git|local|skill):)\b[\w+.-]+:\/|:\d+\//i;

/** One session's transcript, whose options read like `name:rest`. */
const TRANSCRIPT = /^(?:session|history):\/\/[\w-]+(?:\?[\w=&:,-]*)?$/;

/** The programs bash may run: none of them writes, sends, or runs another one without an option {@link ACTS} names. */
const PROGRAMS = ["cat", "cd", "cut", "echo", "grep", "head", "jq", "ls", "rg", "tail", "tr"];
const GIT_READS = ["blame", "diff", "grep", "log", "ls-tree", "merge-base", "rev-list", "rev-parse", "show"];
/** Options that run a program or write a file, in the shortened forms git takes too. */
const ACTS = /^--(?:pre(?!tty)|hostname-bin|o(?!neline$|nly-matching$)|ext)|^-\w*O/;
/** An address, which omp's own `cat` and `ls` would open. */
const ADDRESS = /:\/|^www\./i;
/** A quoted text, a bare one, the end of a command, or a blank. What the shell would expand matches none of them. */
const PIECES = /'([^']*)'|"([^"$`\\]*)"|([^\s'"$`\\#{}()<>;|&]+)|([;|&\n]+)|[ \t]+/gy;

/** The commands of a shell line, each as the words its program gets, or `null` when the shell would expand or redirect something. */
function commandsIn(line: string): string[][] | null {
	const commands: string[][] = [[]];
	let inWord = false;
	let read = 0;
	for (const [piece, single, double, bare, end] of line.matchAll(PIECES)) {
		read += piece.length;
		const words = commands.at(-1)!;
		const text = single ?? double ?? bare;
		if (text === undefined) {
			inWord = false;
			if (end !== undefined) commands.push([]);
		} else {
			words.push(inWord ? words.pop()! + text : text);
			inWord = true;
		}
	}
	return read === line.length ? commands.filter(words => words.length > 0) : null;
}

/** Whether every command of `line` only reads this computer: a list of what may run, since what could send or write has no end. */
function onlyReads(line: string): boolean {
	const commands = commandsIn(line.replace(/(?<=\s)2>(?:&1|\s?\/dev\/null)(?=[\s;|&]|$)/g, ""));
	return commands?.every(([program, ...words]) => {
		if (words.some(word => ACTS.test(word) || ADDRESS.test(word))) return false;
		if (program !== "git") return PROGRAMS.includes(program!);
		while (words[0] === "-C" || words[0] === "--no-pager") words.splice(0, words[0] === "-C" ? 2 : 1);
		return GIT_READS.includes(words[0] ?? "");
	}) ?? false;
}

/** Why the session writing the brief of `dir` may not make this call, or `undefined` when it may. */
export function callRefusal(dir: string, tool: string, input: Record<string, unknown>): string | undefined {
	const path = String(input.path ?? "");
	if (READERS.includes(tool) && (TRANSCRIPT.test(path) || !REMOTE.test(path))) return undefined;
	const check = `bun scripts/morning-brief.ts check ${dir}`;
	// Its other fields start a service, or probe a host.
	const onlyCommand = Object.keys(input).every(key => key === "command" || key === "timeout");
	if (tool === "bash" && onlyCommand && typeof input.command === "string" && (input.command.trim() === check || onlyReads(input.command))) return undefined;
	// The facts and the outcome beside the draft are what holds the session, so it writes neither.
	if (tool === "write" && input.path === join(dir, "draft.json")) return undefined;
	return `The morning brief only reads this computer, and writes ${join(dir, "draft.json")} with write. In bash, give only command and timeout: \`${check}\` alone, or git log, show, diff and grep, rg, cat, head, tail, jq, joined with pipes and \`;\`. Outside single quotes, use no $, backslash, #, braces, parentheses, loop, address, or redirect to a file.`;
}

/**
 * What to send the agent back with when `reply` is not the checked brief of `dir`, or `undefined` when its turn may end.
 * `returns` counts the replies already sent back.
 */
export function returnReply(dir: string, reply: string, returns: number): string | undefined {
	if (settled(dir)) return undefined;
	const result = checked(dir);
	const settle = (outcome: object): void => writeFileSync(join(dir, OUTCOME), `${JSON.stringify({ at: new Date().toISOString(), ...outcome }, null, "\t")}\n`);
	if ("text" in result && plain(reply) === plain(result.text)) {
		if (!result.facts.rehearsal) saveState(result.facts, dirname(dir));
		writeFileSync(join(dir, "brief.md"), `${result.text}\n`);
		settle({ sent: true });
		return undefined;
	}
	const faults = "faults" in result ? result.faults : ["the reply is not the checked brief, word for word"];
	if (returns >= MAX_RETURNS) {
		if (plain(reply) !== plain(GIVEN_UP)) return `The brief failed its check too many times, so it is not sent. Reply with this line only: ${GIVEN_UP}`;
		settle({ sent: false, faults });
		return undefined;
	}
	if ("faults" in result) return `This brief may not be sent yet:\n${faults.map(fault => `- ${fault}`).join("\n")}\nFix ${dir}/draft.json, then reply with the brief alone.`;
	return `The brief passed its check. Reply with exactly this text and nothing before or after it:\n\n${result.text}`;
}
