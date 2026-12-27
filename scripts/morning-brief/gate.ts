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
/** An address outside this computer, which `read` and `grep` would fetch. */
const REMOTE = /(?!(?:session|history|git|local|skill):)\b[\w+.-]+:\/\/|:\d+\//;
/** Signs that hide a command from {@link READS}, or that change how the shell reads quotes. */
const HIDES = /[\\#`]|\$\(/;
/** Options that run a program or write a file, and an option whose name is partly quoted. */
const ACTS = /--(?:pre(?!tty)|hostname-bin|output|op|ext)|\s-\w*O|-[\w-]*''/;
const READS = /^(?:do )?(?:(?:cat|cd|cut|echo|grep|head|jq|ls|rg|tail|tr|wc)(?:\s|$)|sed -n '' |sed -n [\d,]+p |git (?:-C \S+ )?(?:--no-pager )?(?:blame|diff|grep|log|ls-tree|merge-base|rev-list|rev-parse|show)(?:\s|$)|for \w+ in\s|done$)/;

/** Whether every part of `command` only reads: a list of what may run, since what could send or write has no end. */
function onlyReads(command: string): boolean {
	if (HIDES.test(command) || /sed -n (['"])(?![\d,;p ]+\1)/.test(command)) return false;
	const bare = command.replace(/'[^']*'|"[^"]*"/g, "''").replace(/2>&1|[12&]?>\s*\/dev\/null(?=\s|[;|&]|$)/g, "");
	return !ACTS.test(command) && !ACTS.test(bare) && !/[<>]/.test(bare) && bare.split(/[;|&\n]+/).every(part => part.trim() === "" || READS.test(part.trim()));
}

/** Why the session writing the brief of `dir` may not make this call, or `undefined` when it may. */
export function callRefusal(dir: string, tool: string, input: Record<string, unknown>): string | undefined {
	if (READERS.includes(tool) && !REMOTE.test(String(input.path ?? ""))) return undefined;
	const check = `bun scripts/morning-brief.ts check ${dir}`;
	if (tool === "bash" && typeof input.command === "string" && (input.command.trim() === check || onlyReads(input.command))) return undefined;
	if (tool === "write" && typeof input.path === "string" && resolve(input.path).startsWith(dir + sep)) return undefined;
	return `The morning brief only reads this computer, and writes in ${dir} with write. In bash, run \`${check}\` alone, or git log, show, diff and grep, rg, cat, head, tail, sed -n, jq, joined with pipes and \`;\`, with no backslash, #, $(…), or redirect to a file.`;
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
