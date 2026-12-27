/**
 * The morning brief's format « Questions d'abord »: what a draft holds, how it reads, and why one may not reach the user.
 * Every line of a draft names its sources, which the check compares with the gathered {@link Facts} and the rendered
 * brief leaves out.
 */
import { arrayOf, decoder, fields, isNonEmpty } from "../../src/json";
import { ADVICE, QUESTION_WORDS } from "../../templates/omp/agent/extensions/real-choice/question";
import type { Facts, RepoFacts } from "./facts";

/** The words one brief may take, every repository together, as in the longest example the user approved. */
export const BRIEF_WORDS = 400;
const MAX_QUESTIONS = 2;
const MAX_CHANGES = 4;

interface Line {
	text: string;
	/** `commit:<sha>`, `session:<id>`, or `decision:<path>`, each among the gathered facts. */
	sources: string[];
}

interface Question {
	question: string;
	context: string;
	options: { choice: string; effect: string }[];
	/** What happens while the user does not answer. */
	silence: string;
	sources: string[];
}

interface RepoBrief {
	repo: string;
	questions: Question[];
	changed: Line[];
	risk: Line;
}

export interface Draft {
	repos: RepoBrief[];
}

const isLine = fields<Line>({ text: isNonEmpty, sources: arrayOf(isNonEmpty) });
const isQuestion = fields<Question>({
	question: isNonEmpty,
	context: isNonEmpty,
	options: arrayOf(fields<Question["options"][number]>({ choice: isNonEmpty, effect: isNonEmpty })),
	silence: isNonEmpty,
	sources: arrayOf(isNonEmpty),
});
const isRepoBrief = fields<RepoBrief>({ repo: isNonEmpty, questions: arrayOf(isQuestion), changed: arrayOf(isLine), risk: isLine });

/** A value as a {@link Draft}, or `null` when a field is missing or empty. */
export const parseDraft = decoder<Draft>(fields<Draft>({ repos: arrayOf(isRepoBrief) }));

const wordsIn = (text: string): number => text.match(/[\p{L}\p{N}]\S*/gu)?.length ?? 0;
const sentencesIn = (text: string): number => text.split(/[.!?…]+(?=\s|$)/).filter(isNonEmpty).length;

const questionText = ({ question, context, options, silence }: Question): string =>
	[`**${question}**`, context, "", ...options.map(({ choice, effect }) => `- ${choice} : ${effect}`), `- Sans réponse : ${silence}`].join("\n");

const DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "numeric", minute: "2-digit" });

const sectionsOf = (draft: Draft): string[] =>
	draft.repos.map(({ repo, questions, changed, risk }) =>
		[
			`## ${repo}`,
			...(questions.length === 0 ? ["Aucune décision en attente connue sur ce Mac."] : questions.map(questionText)),
			`**Ce qui a changé**\n${changed.map(({ text }) => `- ${text}`).join("\n")}`,
			`**Risque du jour**\n${risk.text}`,
		].join("\n\n"),
	);

/** The brief as the user reads it. */
export const render = (draft: Draft, facts: Pick<Facts, "from">): string => [`**Point du matin**, depuis ${DAY.format(facts.from)}, ${TIME.format(facts.from)}`, ...sectionsOf(draft)].join("\n\n");

const MORE_ADVICE = /\b(?:il vaut mieux|mieux vaut|le plus sage|le mieux (?:est|serait)|de préférence|je (?:te )?(?:conseille|suggère|recommande|propose)|à privilégier|idéalement)\b|(?:recommandé|conseillé)e?s?(?![\p{L}])/iu;
const LIVE = /en ligne|en production|en prod\b|déployé/i;
const NEXT_VERSION = /prochaine version|pas encore/i;
const NOT_LIVE = /\b(?:pas|rien|jamais|aucune?|ni|avant)\b/i;
/** What belongs in the sources: code marks, commit and session ids, and file names. */
const CODE = /`|\*\*|\]\(|https?:|\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b|[\w-]+\.(?:tsx?|jsx?|mjs|json|md|py|rs|gd|cs|sh|ya?ml|sql|toml)\b/i;

/** Why `source` proves nothing in a line about `repo`, or `null` when the facts hold it. */
function sourceFault(source: string, repo: RepoFacts, facts: Facts): string | null {
	const [, kind, id] = /^(commit|session|decision):(.+)$/.exec(source) ?? [];
	if (kind === undefined || id === undefined) return `the source ${source} is not commit:<sha>, session:<id>, or decision:<path>`;
	const held =
		kind === "commit"
			? id.length >= 7 && repo.commits.some(sha => sha.startsWith(id))
			: kind === "decision"
				? repo.decisions.includes(id)
				: id.length >= 13 && facts.repos.some(({ sessions }) => sessions.some(session => session.startsWith(id)));
	return held ? null : `the source ${source} is not among the gathered facts`;
}

/** Why `draft` may not reach the user, one reason per fault; none when it may. */
export function refusals(draft: Draft, facts: Facts): string[] {
	const faults: string[] = [];
	const expected = facts.repos.map(({ repo }) => repo).join(", ");
	const written = draft.repos.map(({ repo }) => repo).join(", ");
	if (written !== expected) faults.push(`it covers ${written || "no repository"}, not the repositories that changed, in this order: ${expected}`);
	const total = wordsIn(sectionsOf(draft).join("\n"));
	if (total > BRIEF_WORDS) faults.push(`it takes ${total} words, ${BRIEF_WORDS} at most for every repository together`);

	for (const { repo, questions, changed, risk } of draft.repos) {
		const known = facts.repos.find(candidate => candidate.repo === repo);
		if (!known) continue;
		const fault = (where: string, what: string): void => void faults.push(`${repo}, ${where}: ${what}`);
		const checkSources = (where: string, sources: string[]): void => {
			if (sources.length === 0) fault(where, "it names no source; find one or take the line out");
			for (const source of sources) {
				const why = sourceFault(source, known, facts);
				if (why) fault(where, why);
			}
		};
		const checkText = (where: string, text: string): void => {
			if (CODE.test(text) || text.includes("\n")) fault(where, "it shows code, a link, an id, a file name, or a line break; say what is seen on screen or in the game, and keep the rest in sources");
			if (text.split(/[.!?;]\s/).some(part => LIVE.test(part) && !NOT_LIVE.test(part))) fault(where, "it says something is online, which a merge does not prove; say it is merged, or not online yet");
		};

		if (questions.length > MAX_QUESTIONS) fault("questions", `it asks ${questions.length}, ${MAX_QUESTIONS} at most`);
		for (const [index, question] of questions.entries()) {
			const where = `question ${index + 1}`;
			const text = questionText(question);
			const words = wordsIn(text);
			if (words > QUESTION_WORDS) fault(where, `it takes ${words} words, ${QUESTION_WORDS} at most with its choices and « Sans réponse »`);
			if (question.options.length !== 2) fault(where, `it offers ${question.options.length} choices, not two`);
			if (!question.question.trimEnd().endsWith("?")) fault(where, "its title is not a question");
			if (sentencesIn(question.context) > 2) fault(where, "its context is longer than two short sentences");
			if (ADVICE.test(text) || MORE_ADVICE.test(text)) fault(where, "it recommends an answer; give each choice its effect and nothing more");
			checkText(where, [question.question, question.context, ...question.options.flatMap(({ choice, effect }) => [choice, effect]), question.silence].join(" "));
			checkSources(where, question.sources);
		}

		if (changed.length === 0 || changed.length > MAX_CHANGES) fault("changed", `it has ${changed.length} lines, 1 to ${MAX_CHANGES}`);
		for (const [index, { text, sources }] of changed.entries()) {
			const where = `changed line ${index + 1}`;
			checkText(where, text);
			checkSources(where, sources);
			if (!NEXT_VERSION.test(text) && sources.some(source => source.startsWith("commit:") && known.unreleased.some(sha => sha.startsWith(source.slice("commit:".length))))) fault(where, "no version holds one of its commits yet; say « Dans la prochaine version »");
			if (sources.length > 0 && !sources.some(source => /^(?:commit|decision):/.test(source))) fault(where, "a change needs a commit or a decision as a source, since a session may tell of work that never landed");
		}

		if (sentencesIn(risk.text) > 2) fault("risk", "it is longer than two sentences");
		checkText("risk", risk.text);
		checkSources("risk", risk.sources);
	}
	return faults;
}
