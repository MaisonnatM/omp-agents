// Whether the user already said yes to merging a pull request, read from the answers omp itself recorded for `ask` and the
// dashboard for `ask_for_session`. A message proves nothing: another session's text arrives as a user message too.
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Project } from "../project/brief";
import { allProjects } from "../project/list";

/** A pull request: its repository, `owner/name`, and its number. */
export interface PrName {
	repo: string;
	number: number;
}

/** A session entry, as far as `mergeApproved` reads it. */
export interface AnswerEntry {
	type: string;
	timestamp?: string;
	message?: { role: string; content?: unknown; toolName?: string; toolCallId?: string; isError?: boolean; details?: unknown };
}

/** One question the user answered: its text, the whole form's, and whether the question concerned the session that ships. */
interface Answered {
	at: string;
	question: string;
	form: string;
	answer: string;
	/** Whether the user also typed a remark in the same form, which may hold a condition. */
	remark: boolean;
	own: boolean;
}

const MERGE = /(?<![\p{L}\p{N}])(?:merg(?:e|ing)|fusion(?:n\p{L}*)?)(?![\p{L}\p{N}])/iu;
/** Putting a pull request live, which a question may ask apart from its merge; a refusal there takes the yes to the merge back. */
const LIVE = /(?<![\p{L}\p{N}])(?:live|en ligne|ready|prête?)(?![\p{L}\p{N}])/iu;
/** A merge of something else than the pull request, such as a conflict to settle or `main` brought into its branch. */
const OTHER_MERGE = /(?<![\p{L}\p{N}])(?:conflicts?|conflits?|into|main|master|rebase\p{L}*)(?![\p{L}\p{N}])/iu;
const YES = /^(?:oui|yes|ok|go|feu vert|merge|fusionne[rz]?|approved?|approuvé|je valide)(?![\p{L}\p{N}])/iu;
/** Words that make a yes wait for something, change it, or take it back; such an answer leaves the question to be asked. */
const CONDITION = /(?<![\p{L}\p{N}])(?:no|not|non|pas|don['’]t|never|jamais|wait|attend\p{L}*|after|après|before|avant|unless|sauf|once|later|tard|if|si|when|quand|until|but|mais|then|puis|first|d['’]abord|chang\p{L}*|retouch\p{L}*|corrig\p{L}*|draft|brouillon|sans|without)(?![\p{L}\p{N}])/iu;

/** The pull requests `text` names: `repo` is `owner/name` or `name`, the word before the number, or absent for a bare `#12`. */
function named(text: string): { repo?: string; number: number }[] {
	const refs = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)|(?:(?<![\w./-])([\w.-]+\/[\w.-]+)#|(?<![\w./-])([\w.-]+) #|#)(\d+)(?!\w)/g;
	return [...text.matchAll(refs)].map(([, url, urlNumber, full, name, number]) => ({ repo: url ?? full ?? name, number: Number(urlNumber ?? number) }));
}

/** Whether the pull requests `text` names include `pr`, and only it; a bare number stands for `pr` only when the question concerned the session that ships it. */
function namesPr(text: string, pr: PrName, own: boolean): "only" | "among" | "no" | "none" {
	const [owner, name] = pr.repo.toLowerCase().split("/");
	const refs = named(text);
	if (refs.length === 0) return "none";
	const known = ({ repo }: { repo?: string }) => repo !== undefined && [name, `${owner}/${name}`].includes(repo.toLowerCase());
	const sure = own || refs.some(ref => known(ref) && ref.number === pr.number);
	// `get-demain #79` may name another repository, so only a word such as `PR` before the number leaves it bare.
	const hits = refs.filter(ref => ref.number === pr.number && (known(ref) || (sure && (ref.repo === undefined || /^(?:prs?|request|merge|fusionner)$/i.test(ref.repo)))));
	return hits.length === 0 ? "no" : hits.length === refs.length ? "only" : "among";
}

/** The questions the user answered in `entries`; `session` keeps `ask_for_session` answers for that session, and marks as its own only those. */
function answeredIn(entries: readonly AnswerEntry[], session?: string): Answered[] {
	const calls = new Map<string, Record<string, unknown>>();
	const found: Answered[] = [];
	for (const { type, timestamp = "", message } of entries) {
		if (type !== "message" || !message) continue;
		if (message.role === "assistant" && Array.isArray(message.content)) {
			for (const block of message.content) if (block?.type === "toolCall" && (block.name === "ask" || block.name === "ask_for_session")) calls.set(block.id, block.arguments ?? {});
			continue;
		}
		if (message.role !== "toolResult" || message.isError || !Array.isArray(message.content)) continue;
		const call = calls.get(message.toolCallId ?? "");
		const text: string = message.content.map(block => (block?.type === "text" ? block.text : "")).join("\n");
		if (!call) continue;
		if (message.toolName === "ask") {
			const html = typeof call.html === "string" ? call.html : "";
			const { answers } = (message.details ?? {}) as { answers?: { name: string; question: string; answer: string }[] };
			// A form that timed out holds its recommended options, which the user never picked.
			if (!text.startsWith("User answers:") || !Array.isArray(answers)) continue;
			const typed = new Set([...html.matchAll(/<(?:textarea\b|input\b(?=[^>]*\btype="?text\b))[^>]*\bname="([^"]*)"/gi)].map(([, name]) => name));
			// The text the form shows, with the addresses its links open.
			const form = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<a\b[^>]*\bhref="([^"]*)"[^>]*>/gi, " $1 ").replace(/<[^>]*>/g, " ").replace(/&#?\w+;/g, " ");
			const remarks = answers.filter(({ name, answer }) => typed.has(name) && String(answer).trim() !== "");
			for (const { name, question, answer } of answers) {
				found.push({ at: timestamp, question, form, answer: String(answer), remark: text.includes("\nOption notes:\n") || remarks.some(remark => remark.name !== name), own: session === undefined });
			}
		} else if (message.toolName === "ask_for_session" && session !== undefined && call.session === session && Array.isArray(call.questions)) {
			// The result repeats each question before its answer, so an answer is read only where the asked question's own text ends.
			const questions = call.questions.map(asked => String(asked?.question ?? "").trim());
			const form = questions.join("\n");
			let rest = text;
			for (const [i, question] of questions.entries()) {
				const start = `Question: ${question}\n\nAnswer: `;
				if (!rest.startsWith(start)) break;
				rest = rest.slice(start.length);
				const next = i + 1 < questions.length ? rest.indexOf(`\n\nQuestion: ${questions[i + 1]}\n\nAnswer: `) : rest.search(/\n\n(?:The dashboard sent this answer|This answer did not reach) /);
				if (next < 0) break;
				found.push({ at: timestamp, question, form, answer: rest.slice(0, next), remark: false, own: true });
				rest = rest.slice(next + 2);
			}
		}
	}
	return found;
}

/**
 * Whether the user's last answer about merging `pr` is a plain yes to a question naming that pull request and no other, in `entries`, the
 * branch of the session that ships it, or `pilot`, its project's Pilot's entries, which hold the questions asked for `session`.
 * A question that names the pull request only by its number counts when it was asked in or for that session; the Pilot's others must name the repository.
 */
export function mergeApproved(pr: PrName, entries: readonly AnswerEntry[], pilot?: { entries: readonly AnswerEntry[]; session: string }): boolean {
	const answers = [...answeredIn(entries), ...(pilot ? answeredIn(pilot.entries, pilot.session) : [])].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
	let approved = false;
	for (const { question, form, answer, remark, own } of answers) {
		const merge = (MERGE.test(question) || MERGE.test(answer)) && !OTHER_MERGE.test(question);
		if (!merge && !LIVE.test(question)) continue;
		const inQuestion = namesPr(question, pr, own);
		const names = inQuestion === "none" ? namesPr(form, pr, own) : inQuestion;
		if (names === "no" || names === "none") continue;
		const plain = answer.trim().replace(/\s*\((?:recommended|recommandé)\)$/i, "");
		if (remark || !YES.test(plain) || CONDITION.test(plain)) approved = false;
		else if (merge && names === "only") approved = true;
	}
	return approved;
}

/** The entries of the Pilot of the one of `projects` where `session` holds a step left to do, read from the Pilot's file beside `sessionFile`'s folder. */
export async function pilotAnswers(session: string, sessionFile: string | undefined, projects: readonly Project[] = allProjects()): Promise<{ entries: AnswerEntry[]; session: string } | undefined> {
	const pilot = projects.find(project => project.pilot && project.pilot.sessionId !== session && project.steps.some(step => !step.done && step.sessionId === session))?.pilot?.sessionId;
	if (!pilot || !sessionFile) return undefined;
	const root = dirname(dirname(sessionFile));
	for (const folder of readdirSync(root, { withFileTypes: true })) {
		if (!folder.isDirectory()) continue;
		const file = readdirSync(join(root, folder.name)).find(name => name.endsWith(`_${pilot}.jsonl`));
		if (!file) continue;
		// A Pilot's file reaches tens of megabytes, so only the lines that can hold a question or its answer are parsed.
		const lines = (await Bun.file(join(root, folder.name, file)).text()).split("\n").filter(line => /"(?:name|toolName)":"ask(?:_for_session)?"/.test(line));
		return { session, entries: lines.flatMap(line => {
			try {
				return [JSON.parse(line) as AnswerEntry];
			} catch {
				return [];
			}
		}) };
	}
	return undefined;
}
