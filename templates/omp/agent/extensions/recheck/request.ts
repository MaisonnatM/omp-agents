/** What the user's messages ask of a change: the checks they name, the files they allow, and the actions beyond files they ask for. */
import { commands } from "../shell/commands";
import { isCheckCommand } from "../ship/checks";

/** What a session may do to a repository's history or to another machine, which a relaunch never allows by itself. */
export type Action = "commit" | "push" | "land" | "pr" | "remote";

/** `source` as whole words, whatever their accents and case. */
const word = (source: string) => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`, "iu");

const NEGATION = word("don['’]?t|do not|never|no|not|without|skip|sans|jamais|ni|aucune?|pas|ne|n['’]\\p{L}+");
const FAILURE = word("fail\\p{L}*|échec\\p{L}*|échou\\p{L}*|red|rouges?|broken|cassée?s?|KO|errors?|erreurs?|contest\\p{L}*|disput\\p{L}*|flaky|instables?");
const SUCCESS = word("pass|passe[ds]?|passent|passing|green|verte?s?|réussi\\p{L}*|succe\\p{L}*|succès|ok");
const CHECK = word("checks?|checker|tests?|typecheck|lint|CI|verifier|verified|verify|contrôles?|vérif\\p{L}*");
const CONDITION = word("if|when|unless|until|si|quand|lorsque|tant que|jusqu['’]à");
const EDITS = word("modif\\p{L}*|chang\\p{L}*|edit\\p{L}*|touch\\p{L}*|writ\\p{L}*|écri\\p{L}*|alter\\p{L}*");
const ONLY = word("only|seule?s?|uniquement|exclusively|(?:nothing|anything|no file|any file)(?: else)? (?:but|except|outside|other than)|rien (?:d['’]autre )?(?:que|sauf|hors)|ne \\p{L}+ que");
/** A path with a directory or an extension. */
const PATH = /^(?:\.\/)?(?:[\w@.*-]+\/)+[\w@.*-]*$|^[\w@-][\w@.-]*\.[a-z]\w{0,5}$/i;

const sentences = (text: string) => text.split(/(?<=[.!?;])\s+|\n+/).filter(sentence => sentence.trim());

/** The words of `sentence` outside and inside code spans, without the punctuation around them. */
const tokens = (sentence: string) => sentence.replace(/`/g, " ").split(/\s+/).map(token => token.replace(/^[("'«]+|[)"'».,;:!?]+$/g, "")).filter(Boolean);

/** The runners whose name in plain prose can only start a command, unlike `make` and `go`. */
const RUNNER = /^(?:bunx?|npm|npx|pnpm|yarn|cargo|deno|uv|uvx|pytest|vitest|jest|tsc)$/;

/** The check a plain sentence spells from its word `at` on: the shortest run of words that is a check, with the paths and options after it. */
function plainCheck(words: string[], at: number): string[] | undefined {
	if (!RUNNER.test(words[at])) return undefined;
	const bare = (token: string) => token.replace(/[)"'».,;:!?]+$/, "");
	for (let end = at + 1; end <= Math.min(at + 4, words.length); end++) {
		const check = [...words.slice(at, end - 1), bare(words[end - 1])];
		if (!isCheckCommand(check, [])) continue;
		for (let i = end; bare(words[i - 1]) === words[i - 1] && i < words.length && (words[i].startsWith("-") || PATH.test(bare(words[i]))); i++) check.push(bare(words[i]));
		return check;
	}
	return undefined;
}

/** The checks `text` asks for, each as its words: those in a code span, on a line of a code block, or spelled in prose, but not those it says to leave out. */
export function namedChecks(text: string): string[][] {
	const found: string[][] = [];
	const add = (lines: string[][]) => {
		for (const words of lines) if (isCheckCommand(words, []) && !found.some(known => known.join(" ") === words.join(" "))) found.push(words);
	};
	const prose = text.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, block: string) => {
		for (const line of block.split("\n")) add(commands(line.replace(/^\s*\$ /, "")));
		return "\n";
	});
	for (const sentence of sentences(prose)) {
		// A negation counts within its clause: "without changing the tests, run X" still asks for X.
		const refused = (before: string) => NEGATION.test(before.split(/,|\b(?:but|mais|then|puis)\b/).at(-1) ?? "");
		const plain = sentence.replace(/`([^`]+)`/g, (span, line: string, at: number) => {
			if (!refused(sentence.slice(0, at))) add(commands(line));
			return " , ".padEnd(span.length);
		});
		const words = plain.split(/\s+/).filter(Boolean);
		for (let i = 0; i < words.length; i++) {
			const check = plainCheck(words, i);
			if (!check) continue;
			if (!refused(words.slice(0, i).join(" "))) add([check]);
			i += check.length - 1;
		}
	}
	return found;
}

/** The files `text` limits the change to, such as "Only `src/a.ts` may change"; none when it sets no limit. */
export function allowedFiles(text: string): string[] {
	return sentences(text).filter(sentence => ONLY.test(sentence) && EDITS.test(sentence)).flatMap(tokens).filter(token => PATH.test(token));
}

/** The files `text` names, in a code span or in prose, but not in a sentence holding a negation, which may forbid them. */
export function namedFiles(text: string): string[] {
	return sentences(text).filter(sentence => !NEGATION.test(sentence)).flatMap(tokens).filter(token => PATH.test(token) && !token.includes("://"));
}

/** Whether `text` speaks of a copy other than the checkout at `root`, by an absolute path outside it. */
export function namesOtherCopy(text: string, root: string): boolean {
	return tokens(text).some(token => /^[~/]\/?\w/.test(token) && token !== root && !token.startsWith(`${root}/`));
}

/** The start of a sentence or a word that leads to an order, so "these commit messages" orders nothing. */
const ORDER = "(?:^|[,:(]|(?<![\\p{L}])(?:and|then|also|please|now|just|you can|can you|go|et|puis|ensuite|aussi|maintenant|tu peux|peux-tu|vas-y))\\s*(?:please |then |also |just |puis |aussi )?";
const order = (verbs: string) => new RegExp(`${ORDER}(?:${verbs})(?![\\p{L}])(?! (?:messages?|hash|history|log|id|conflicts?)\\b)`, "iu");
const ORDERS: { asks: RegExp; allows: Action[] }[] = [
	{ asks: order("commit(?:s|te[rz]?|e[rz]?)?|(?:make|create|fais|crée) (?:an? |the |un |le |des )?commits?"), allows: ["commit"] },
	{ asks: order("push(?:e[rsz]?)?|pousse[rsz]?"), allows: ["commit", "push"] },
	{ asks: order("land|merge[rsz]?|fusionne[rsz]?"), allows: ["commit", "push", "land"] },
	{ asks: order("(?:open|create|make|draft|put|ship|ouvre|crée|fais|mets)[^.;]*?(?:PR|pull request)"), allows: ["commit", "push", "pr"] },
	{ asks: order("post(?:e[rsz]?)?|publish|publie[rsz]?|send|envoie[sz]?|deploy|déploie[sz]?|release"), allows: ["remote"] },
];

/** The actions beyond the files that `text` orders; a sentence holding a negation orders none. */
export function orderedActions(text: string): Set<Action> {
	const asked = sentences(text).filter(sentence => !NEGATION.test(sentence));
	return new Set(ORDERS.filter(({ asks }) => asked.some(sentence => asks.test(sentence.trim()))).flatMap(({ allows }) => allows));
}

/** Whether `text` states that a check failed or is disputed, rather than what to do if it fails. */
export function reportsFailure(text: string): boolean {
	return sentences(text).some(sentence => FAILURE.test(sentence) && !CONDITION.test(sentence) && (CHECK.test(sentence) || namedChecks(sentence).length > 0));
}

/** The SHA-256 sums of the files `text` says a check it names passed on; none when it reports no pass, since only a sum ties a pass to the files. */
export function passedSums(text: string): string[] {
	if (!SUCCESS.test(text) || FAILURE.test(text) || namedChecks(text).length === 0) return [];
	return text.match(/\b[0-9a-f]{64}\b/gi)?.map(sum => sum.toLowerCase()) ?? [];
}

/** Whether `text` asks to read or review and to change nothing. */
export function readOnly(text: string): boolean {
	if (/\bread[- ]only\b|\blecture seule\b|\b(?:don['’]?t|do not|without) (?:chang|edit|modify|touch)\w* (?:anything|any)\b|\bne (?:change|modifie|touche)\w* (?:à )?rien\b|\bsans rien (?:changer|modifier)\b/i.test(text)) return true;
	const reviews = /^\W*(?:please |can you |could you |peux-tu |tu peux )?(?:(?:do|make|fais|lance)\w* (?:an? |une |la )?)?(?:deep |code )?(?:review|revue|relis|audit)\b/i.test(text);
	return reviews && !word("fix\\p{L}*|corrig\\p{L}*|apply|applique\\p{L}*|implement\\p{L}*").test(text);
}

/** Whether `text` tells the session to stop, or to leave its checks out. */
export function refusesChecks(text: string): boolean {
	if (/^\W*(?:stop|arrête|halt|pause|attends|wait)(?![\p{L}])/iu.test(text)) return true;
	return sentences(text).some(sentence => NEGATION.test(sentence) && word("run|rerun|lance\\p{L}*|relance\\p{L}*|exécute\\p{L}*|joue\\p{L}*").test(sentence) && CHECK.test(sentence) && namedChecks(sentence).length === 0);
}

/** Whether `text`, a prompt or a reply, speaks of a check or of its result. */
export const mentionsCheck = (text: string) => CHECK.test(text) || SUCCESS.test(text) || namedChecks(text).length > 0;

/** Whether `text`, a prompt or a reply, ends by asking something, before any suggested prompts. */
export function endsOnQuestion(text: string): boolean {
	const lines = text.split(/^(?:Suggestions|Further):\s*$/m)[0].split("\n").map(line => line.trim()).filter(Boolean);
	return /\?[\s*_"'»)]*$/.test(lines.at(-1) ?? "");
}
