import type { MemoryDoc } from "./memory";

/** A memory whose slug starts with this is a preference of the user's, which stays in every session's context. */
export const PREFERENCE_PREFIX = "pref-";
export const PREFERENCES_TYPE = "omp-agents.preferences";
export const FEEDBACK_TYPE = "omp-agents.feedback";

/** How a reply marks feedback that holds for one thing only, so nothing is saved. */
const ONE_OFF = /\bone-off\b/i;
/** Longer messages are pasted briefs and plans, which say "must" and "never" without correcting anything. */
const FEEDBACK_MAX = 1500;

/** Wording that corrects a look, a behavior, or a way of working, in English and French. */
const FEEDBACK = new RegExp(
	[
		String.raw`\b(?:way )?too (?!many requests|long to respond)\p{L}+`,
		String.raw`\btrop (?:de )?\p{L}+`,
		String.raw`\b(?:ugly|horrible|awful|moches?|laide?s?)(?!\p{L})`,
		String.raw`\bi (?:don['’]?t|do not|didn['’]?t|did not) (?:like|want|love|ask)\b`,
		String.raw`\bi (?:prefere?|hate|wanted|expected)\b`,
		String.raw`\bje veux (?:que|plus|pas)\b`,
		String.raw`^[\s-]*pas d(?:e\b|['’])`,
		String.raw`\bje (?:pr[ée]f[èe]re|d[ée]teste|voulais|(?:ne )?veux pas|n['’]?aime pas|aime pas)(?!\p{L})`,
		String.raw`\b(?:should|must)(?:n['’]?t| not| never| always)? (?:be|open|have|use|look|stay|show|go|feel)\b`,
		String.raw`\b(?:instead of|rather than|plut[oô]t qu|au lieu d)`,
		String.raw`\b(?:always|never|toujours|jamais|no more)\b`,
		String.raw`(?:^|[.,!?]\s*)stop (?!both|all|the|it|this|that)\p{L}+`,
		String.raw`(?<!\p{L})(?:doit|doivent|devrait|devraient)(?!\p{L})`,
		String.raw`\b(?:pas assez|not enough|still not|feels? (?:off|wrong|cheap|weird))\b`,
		String.raw`\b(?:don['’]?t|do not) (?:use|put|add|make|show|ask)\b`,
		String.raw`\btu m['’]?as pas\b`,
		String.raw`\bi (?:already )?(?:said|told)\b`,
		String.raw`\bj['’]?(?:ai|avais) (?:d[ée]j[àa] )?dit\b`,
		String.raw`\bles? .{2,60} (?:se fait|se font) tou(?:t|s|tes)\b`,
	].join("|"),
	"iu",
);

/** Whether `prompt`, as the user typed it, reads as feedback that may hold beyond the thing it is about. */
export function readsAsFeedback(prompt: string): boolean {
	return prompt.length <= FEEDBACK_MAX && !/^\s*[[<]/.test(prompt) && FEEDBACK.test(prompt);
}

const WHERE = `save it with project_memory as a fact whose slug starts with \`${PREFERENCE_PREFIX}\` and whose line is the rule, with the user's words in the body; or, when it holds in every repository, as one line in ~/.omp/agent/AGENTS.md. Update the preference that already covers it rather than add another`;

export const FEEDBACK_NOTE = `The user's message reads as feedback. Besides doing what it asks, when it tells how they want things beyond this one spot (a look, a pattern, a way of working), ${WHERE}. Then say "Remembered:" and the rule in your reply. When it holds for this one thing only, save nothing and put a short "One-off:" line with the reason in your reply.`;

export const FEEDBACK_CHECK = `The user gave feedback this turn, and it was neither saved nor marked as a one-off, so they would have to say it again. If it holds beyond this one spot, ${WHERE}. Then give your last reply again in full, with a "Remembered:" line and the rule, or a "One-off:" line and the reason.`;

/** Whether `reply` tells the user their feedback is for one thing only. */
export const marksOneOff = (reply: string): boolean => ONE_OFF.test(reply);

/** `doc` without the preferences, which {@link preferencesText} shows. */
export function withoutPreferences(doc: MemoryDoc): MemoryDoc {
	return { memories: Object.fromEntries(Object.entries(doc.memories).filter(([slug]) => !slug.startsWith(PREFERENCE_PREFIX))) };
}

/** The repository's preferences as the sessions read them, `""` for none. */
export function preferencesText(doc: MemoryDoc): string {
	const lines = Object.entries(doc.memories)
		.filter(([slug]) => slug.startsWith(PREFERENCE_PREFIX))
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.map(([slug, { line }]) => `- ${slug}: ${line}`);
	if (lines.length === 0) return "";
	return ["<user_preferences>", "What the user already told sessions in this repository. Follow each one without being told again; a newer message of theirs wins, and then the preference needs an update.", ...lines, "</user_preferences>"].join("\n");
}

interface ShownEntry {
	type: string;
	customType?: string;
	content?: unknown;
}

/** The preferences message in the context since the last compaction, `""` when there is none. */
export function shownPreferences(entries: readonly ShownEntry[]): string {
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if (entry?.type === "compaction") return "";
		if (entry?.type === "custom_message" && entry.customType === PREFERENCES_TYPE) return typeof entry.content === "string" ? entry.content : "";
	}
	return "";
}

export const NO_PREFERENCES = "<user_preferences>\nThe user took back every preference listed earlier.\n</user_preferences>";
