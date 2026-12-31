/** The words one question may take, its options included. */
export const QUESTION_WORDS = 60;

/** Words that push the user toward one answer. */
export const ADVICE = /\((?:recommended|recommandée?|conseillée?)(?=[\s,;:)])|\b(?:I recommend|my advice|je recommande|je conseille|mon avis)\b/i;
/** The option that asks for the agent's pick, which a form offers and never answers. */
const ASKS_ADVICE = /recommand(?:es|ez)\b|you recommend\b/gi;
const UNSURE = /je ne sais pas|(?:I['’]m )?not sure|I don['’]t know/gi;

/**
 * Why an `ask` form may not reach the user, or undefined when it may: it must leave the choice to them, so it is short,
 * favors no option, and lets them ask for the agent's pick or say they don't know. What a form shows to be approved (`pre`, `table`) is not counted.
 * A form marked `data-batch`, a routine's, a Pilot's, or a review's list, may be long and need neither of those two options, but still
 * favors nothing.
 */
export function questionRefusal(html: string): string | undefined {
	// A deck of cards takes a yes or a no per card, with no option to favor.
	if (/<booldeck\b/i.test(html)) return undefined;
	const batch = /<form\b[^>]*\sdata-batch\s*=\s*["']?(?:routine|pilot|review)\b/i.test(html);
	const controls = html.match(/<(?:input|select|textarea|option)\b[^>]*>/gi) ?? [];
	const nameOf = (tag: string): string => /\bname\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1] ?? "";
	const questions = new Set(controls.map(nameOf).filter(Boolean));
	const choices = new Set(controls.filter(tag => /\btype\s*=\s*["']?radio\b/i.test(tag)).map(nameOf));
	const text = html
		.replace(/<!--[\s\S]*?-->|<(pre|table|svg)\b[\s\S]*?<\/\1>/gi, " ")
		.replace(/<[^>]*>/g, " ")
		.replace(/&(?:nbsp|#160);/gi, " ");
	const words = text.match(/[\p{L}\p{N}]\S*/gu)?.length ?? 0;
	const limit = QUESTION_WORDS * Math.max(1, questions.size);

	const faults: string[] = [];
	if (!batch && words > limit) faults.push(`cut it from ${words} words to ${limit} at most, ${QUESTION_WORDS} per question; only a \`pre\` or a \`table\` the user approves is not counted`);
	// Quoted values go first, so a label such as value="checked" is not taken for the attribute.
	if (controls.some(tag => /\s(?:checked|selected)\b/i.test(tag.replace(/"[^"]*"|'[^']*'/g, '""')))) faults.push("preselect nothing");
	if (ADVICE.test(text)) faults.push("take your recommendation out, and give your opinion once the user has answered");
	const lacks = (option: RegExp): boolean => !batch && (text.match(option)?.length ?? 0) < choices.size;
	if (lacks(ASKS_ADVICE) || lacks(UNSURE)) faults.push('end each list of options with "Tu recommandes quoi ?" and "Je ne sais pas", in the user\'s language');
	if (faults.length === 0) return undefined;
	return `This question does not leave the choice to the user. Fix it and ask again: ${faults.join("; ")}. If the choice is easy to undo, don't ask: decide, and say so in one line.`;
}
