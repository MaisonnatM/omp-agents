/** What the user's messages ask of a change: the checks they name, the files they allow, and the actions beyond files they ask for. */
import { commands } from "../shell/commands";
import { isCheckCommand } from "../ship/checks";

/** What a session may do to a repository's history or to another machine, which a relaunch never allows by itself. */
export type Action = "commit" | "push" | "land" | "pr" | "remote";

/** `source` as whole words, whatever their accents and case. */
const word = (source: string) => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`, "iu");

const NEGATION = word("don['’]?t|do not|never|no|not|without|skip|sans|jamais|ni|aucune?|pas|ne|n['’]\\p{L}+");
const FAILURE = word("fail\\p{L}*|échec\\p{L}*|échou\\p{L}*|red|rouges?|broken|cassée?s?|KO|errors?|erreurs?|contest\\p{L}*|disput\\p{L}*|flaky|instables?");
const PASSES = "pass|passe[ds]?|passent|passing|green|verte?s?|réussi\\p{L}*|succe\\p{L}*|succès|ok";
const SUCCESS = word(PASSES);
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

const RESTORE = order("(?:restore|revert|overwrite|go back to|(?:reviens|revenez|revenir) (?:à|aux?)|(?:put|set|bring|change|switch) [^.;]*?back|remet(?:s|tre|tez)|rétabli(?:s|r|ssez)|restaure[rsz]?|écrase[rsz]?)(?! pas(?![\\p{L}]))");

/** The files `text` orders to put back, none named when it says only "restore it"; `undefined` when it orders nothing of the kind. */
export function restoreOrder(text: string): string[] | undefined {
	const clauses = sentences(text).flatMap(sentence => sentence.split(/,\s*|\s(?=(?:but|mais|without|sans)\s)/));
	const ordered = clauses.filter(clause => !NEGATION.test(clause) && RESTORE.test(clause.trim().replace(/^(?:ok(?:ay)?|yes|oui|d['’]accord)\s+/i, "")));
	return ordered.length === 0 ? undefined : ordered.flatMap(namedFiles);
}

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

/** `text` before any suggested prompts. */
const body = (text: string) => text.split(/^(?:Suggestions|Further):\s*$/m)[0];
const QUESTION = /\?[\s*_"'»)]*$/;

/** Whether `text`, a prompt or a reply, ends by asking something, before any suggested prompts. */
export function endsOnQuestion(text: string): boolean {
	return QUESTION.test(body(text).split("\n").map(line => line.trim()).filter(Boolean).at(-1) ?? "");
}

const VERIFIED = "verified|validated|vérifiée?s?|validée?s?";
/** Words that deny what follows them, as in "not yet verified" and "non vérifié". */
const DENIES = "non|no|not|never|cannot|without|sans|jamais|pas|ne|n['’]\\p{L}+|\\p{L}+n['’]t";
/** Words that put what follows them under a condition, in an obligation, or in the past. */
const SUSPENDS = "if|whether|when|until|once|unless|before|to be|must|should|earlier|previous\\p{L}*|had|si|quand|fois|avant|être|doit|précéd\\p{L}*|avait|était";
/** `what` at most three words after one of `words`, in the same clause. */
const after = (words: string, what: string) => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${words})(?:[\\s-]+(?!(?:and|et|but|mais)\\s)[^\\s,;:.]+){0,3}?[\\s-]+(?:${what})(?![\\p{L}\\p{N}_])`, "giu");
/** Whether `sentence` states `what`, neither denied nor supposed, before the question it may end on: "The change is verified, can I go on?" does. */
function states(sentence: string, what: string): boolean {
	const told = QUESTION.test(sentence) ? sentence.split(/[,;:]|\s[-–—]\s/).slice(0, -1).join(", ") : sentence;
	return word(what).test(told.replace(after(`${DENIES}|${SUSPENDS}`, what), " "));
}
/** "I verified the file" tells what the agent looked at, not that the change is proven. */
const LOOKED = new RegExp(`(?<![\\p{L}])(?:ai|avons|I|we|have|ve)\\s+(?:(?:bien|aussi|déjà|également|ensuite|donc|also|already|then|just|have)\\s+){0,2}(?:${VERIFIED})(?![\\p{L}])`, "giu");
const PUBLISH = word("merg\\p{L}*|commit\\p{L}*|push\\p{L}*|land|landing|publish\\p{L}*|deploy\\p{L}*|release|ship|PR|pull request|fusion\\p{L}*|pousse[rsz]?|publie[rsz]?|déploie\\p{L}*|déployer");
const DECIDE = new RegExp("(?:^\\W*|[:,(]\\s*)(?:please\\s+|merci de\\s+)?(?:confirm(?:e[rsz]?)?|d[eé]cide[rsz]?|choose|choisi(?:s|r|ssez)|pick|tell me|let me know|say (?:if|whether|which|what)|dis|dites|tranche[rsz]?|précise[rsz]?|indique[rsz]?)(?![\\p{L}])", "iu");
const YOURS = word("your (?:call|choice|decision|answer|confirmation|input)|up to you|need you to|(?:ta|votre) (?:décision|réponse|confirmation)|(?:ton|votre) choix|à (?:toi|vous) de|(?:te|vous) laisse|should I|shall I|do you want|dois-je|faut-il|veux-tu|voulez-vous");
/** A "Needs you" line that offers an alternative, such as "keep `3` or go back to `2`". */
const EITHER = /^\W*needs you\W.*\s(?:or|ou|whether|which|si)\s/iu;

/** Whether `sentence` asks the user to decide something of the change, not only whether to publish it: "keep `3` or revert my commit" does. */
function asksDecision(sentence: string): boolean {
	const choices = sentence.replace(/\s(?:or not|ou (?:non|pas))(?!\p{L})/giu, "").split(/\s(?:or|ou)\s/i);
	return !choices.every(choice => PUBLISH.test(choice)) && [QUESTION, DECIDE, YOURS, EITHER].some(pattern => pattern.test(sentence));
}

/** The sentences of `reply` before any suggested prompts, without its bold marks. */
const stated = (reply: string) => sentences(body(reply).replace(/\*+/g, ""));

/** Whether `reply` calls the change verified. */
export const claimsVerified = (reply: string) => stated(reply).some(sentence => states(sentence.replace(LOOKED, " "), VERIFIED));

/**
 * Whether `reply` leaves the change for the user to settle: it asks them something, or reports the change as not verified and asks for a decision
 * however it is punctuated. One that calls the change verified, claims a pass with no word of what is not verified, or asks only whether to publish leaves nothing to them.
 */
export function leavesToUser(reply: string): boolean {
	if (claimsVerified(reply)) return false;
	const said = stated(reply);
	const passes = said.some(sentence => states(sentence, VERIFIED) || ((CHECK.test(sentence) || namedChecks(sentence).length > 0) && states(sentence, PASSES)));
	const unproven = said.some(sentence => word("unverified").test(sentence) || sentence.search(after(`${DENIES}|unable to|impossible de|reste à`, `${VERIFIED}|verify|vérifier`)) !== -1);
	if (unproven || (!passes && reportsFailure(said.join("\n")))) return said.some(asksDecision);
	return !passes && endsOnQuestion(reply) && asksDecision(said.at(-1) ?? "");
}
