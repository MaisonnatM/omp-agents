import { expect, test } from "bun:test";
import { applyLearningChanges } from "./learning";
import { withAgentChanges } from "./learning-agent";
import { parseLearningChange, parseLearningState } from "./learning-parse";
import { EMPTY_LEARNING, type LearningState, type Mistake, newTrack } from "./shared/learning";

const TRACK = newTrack("maths", "Maths : de la 5e à la 2nde", "5e", "2nde", "2026-12-14T09:00:00.000Z");
const STATE: LearningState = { tracks: [TRACK] };

const mistake = (id: string, fields: Partial<Mistake> = {}): Mistake => ({
	id,
	at: "2026-12-14",
	trying: "Réduire 3/4 + 1/6",
	said: "3/4 + 1/6 = 4/10",
	missed: "Le dénominateur commun",
	confidence: 4,
	hint: "Que vaut 1/2 + 1/2 ?",
	recheck: "Une recette à doubler, en fractions",
	outcome: null,
	...fields,
});

const applied = (state: LearningState, ...changes: Parameters<typeof applyLearningChanges>[1]): LearningState => {
	const result = applyLearningChanges(state, changes);
	if ("error" in result) throw new Error(result.error);
	return result.ok;
};

test("the first try is saved once and never overwritten, though the same one sent again applies", () => {
	const firstTry = { at: "2026-12-14", answer: "Je ne sais pas, peut-être 4/10 ?", confidence: 2 };
	const state = applied(STATE, { op: "set-first-try", trackId: "maths", firstTry });
	expect(state.tracks[0].firstTry).toEqual(firstTry);
	expect(applyLearningChanges(state, [{ op: "set-first-try", trackId: "maths", firstTry }])).toEqual({ ok: state });
	expect(applyLearningChanges(state, [{ op: "set-first-try", trackId: "maths", firstTry: { ...firstTry, answer: "11/12" } }])).toEqual({ error: "the first try is already saved and is never overwritten" });
});

test("a batch applies whole or not at all, and a change to a missing track is refused", () => {
	const result = applyLearningChanges(STATE, [
		{ op: "set-next", trackId: "maths", next: { at: "2026-12-15", assignment: "Trois fractions de recette" } },
		{ op: "remove-mistake", trackId: "maths", mistakeId: "nope" },
	]);
	expect(result).toEqual({ error: "no mistake has id nope" });
	expect(applyLearningChanges(STATE, [{ op: "set-goal", trackId: "surf", goal: TRACK.goal }])).toEqual({ error: "no track has id surf" });
});

test("a mistake's edit replaces it in place, and a change that changes nothing keeps the same state", () => {
	const state = applied(STATE, { op: "add-mistake", trackId: "maths", mistake: mistake("a") }, { op: "add-mistake", trackId: "maths", mistake: mistake("b") });
	const edited = applied(state, { op: "edit-mistake", trackId: "maths", mistake: mistake("a", { outcome: "caught" }) });
	expect(edited.tracks[0].mistakes.map(({ id, outcome }) => [id, outcome])).toEqual([["a", "caught"], ["b", null]]);
	expect(applied(edited, { op: "add-mistake", trackId: "maths", mistake: mistake("b") })).toBe(edited);
});

test("a confidence is rounded to the nearest whole number from 1 to 5, and refused outside", () => {
	const firstTry = { at: "2026-12-14", answer: "4/10", confidence: 3.5 };
	expect(parseLearningChange({ op: "set-first-try", trackId: "maths", firstTry })).toEqual({ ok: { op: "set-first-try", trackId: "maths", firstTry: { ...firstTry, confidence: 4 } } });
	expect(parseLearningChange({ op: "set-first-try", trackId: "maths", firstTry: { ...firstTry, confidence: 5.6 } })).toEqual({ error: "change.firstTry.confidence must be a number from 1 to 5" });
});

test("a change is held to its limits with the field and its rule, and the file only to its shape", () => {
	expect(parseLearningChange({ op: "set-skills", trackId: "maths", skills: [{ name: "Fractions", level: 6 }] })).toEqual({ error: "change.skills[0].level must be a whole number from 0 to 5" });
	const source = { id: "s", url: "", title: "Manuel Sésamath 2nde, chapitre 3, § 2", gap: "Fonctions affines", term: "coefficient directeur", explanation: "De combien f monte quand x avance de 1", example: "f(x) = 2x + 3 monte de 2", counterExample: "f(x) = x² ne monte pas d'autant à chaque pas" };
	expect(parseLearningChange({ op: "add-source", trackId: "maths", source })).toEqual({ ok: { op: "add-source", trackId: "maths", source } });
	expect(parseLearningChange({ op: "add-source", trackId: "maths", source: { ...source, url: "javascript:alert(1)" } })).toEqual({ error: "change.source.url must be empty or an http or https address of at most 2000 characters" });
	expect(parseLearningChange({ op: "add-source", trackId: "maths", source: { ...source, term: " " } })).toEqual({ error: "change.source.term must be 1 to 200 characters, not only blanks" });
	expect(parseLearningChange({ op: "set-skills", trackId: "maths", skills: [{ name: "Fractions", level: 2, firstBucket: "maybe" }] })).toEqual({ error: "change.skills[0].firstBucket must be one of alone, hint, stuck" });
	expect(parseLearningChange({ op: "fly" })).toEqual({ error: expect.stringContaining("change.op must be one of add-track") });
	const kept = parseLearningChange({ op: "remove-track", trackId: "maths", extra: true });
	expect(kept).toEqual({ ok: { op: "remove-track", trackId: "maths" } });
	const stored = { tracks: [{ ...TRACK, skills: [{ name: "Fractions", level: 9, firstBucket: null }] }] };
	expect(parseLearningState(stored)).toEqual(stored);
	expect(parseLearningState({ tracks: [{ ...TRACK, firstTry: "oui" }] })).toBeNull();
});

test("an agent's request merges a mistake's fields over it as it stands, and may not remove what the user keeps", () => {
	const state = applied(STATE, { op: "add-mistake", trackId: "maths", mistake: mistake("a") });
	const next = withAgentChanges(state, [
		{ sessionId: "s1", change: { op: "edit-mistake", trackId: "maths", id: "a", fields: { outcome: "hint" } } },
		{ sessionId: "s2", change: { op: "remove-mistake", trackId: "maths", mistakeId: "a" } },
		{ sessionId: "s3", change: { op: "add-track", track: newTrack("surf", "Surf", "niveau 2", "niveau 4", "2026-12-14T10:00:00.000Z") } },
	]);
	expect(next.tracks.map(({ id }) => id)).toEqual(["maths", "surf"]);
	expect(next.tracks[0].mistakes).toEqual([mistake("a", { outcome: "hint" })]);
	expect(withAgentChanges(EMPTY_LEARNING, [{ change: { op: "add-track", track: TRACK } }])).toBe(EMPTY_LEARNING);
});
