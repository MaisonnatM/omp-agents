import { afterEach, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type LearningState, newTrack, type Track } from "../shared/learning";
import { loadExtension } from "./fake-extension-api";
import learningExtension, { LEARNING_FLAGS, type LearningParams, readLearning } from "./learning-extension";

const dirs: string[] = [];
afterEach(() => {
	setSystemTime();
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const TRACK = newTrack("maths", "Maths : de la 5e à la 2nde", "5e", "2nde", "2026-12-14T09:00:00.000Z");

/** The `learning` tool of session `session-1`, over a learning file holding `state` and an empty inbox. */
function learning(state: LearningState = { tracks: [TRACK] }) {
	const root = mkdtempSync(join(tmpdir(), "omp-agents-learning-tool-"));
	dirs.push(root);
	const paths = { file: join(root, "learning.json"), inbox: join(root, "learning-inbox") };
	writeFileSync(paths.file, JSON.stringify(state));
	const session = loadExtension(learningExtension, new Map([[LEARNING_FLAGS.file, paths.file], [LEARNING_FLAGS.inbox, paths.inbox]]));
	const call = async (params: LearningParams) => (await session.call("learning", params)).content.map(({ text }) => text).join("\n");
	const left = () => readdirSync(paths.inbox).sort().map(name => JSON.parse(readFileSync(join(paths.inbox, name), "utf8")));
	return { call, left, session, track: (): Track => readLearning(paths).tracks[0] };
}

test("the first try is left verbatim with today's date, the next read holds it, and a second first try is refused with nothing left", async () => {
	setSystemTime(new Date("2026-12-14T12:00:00"));
	const tool = learning();
	await tool.call({ action: "first_try", track: "maths", answer: "  3/4 + 1/6 = 4/10  ", confidence: 3 });
	expect(tool.track().firstTry).toEqual({ at: "2026-12-14", answer: "  3/4 + 1/6 = 4/10  ", confidence: 3 });
	await expect(tool.call({ action: "first_try", track: "maths", answer: "11/12", confidence: 5 })).rejects.toThrow("the first try is already saved and is never overwritten");
	expect(tool.left()).toHaveLength(1);
});

test("a mistake is added with its quote, its outcome set later by an edit of that field alone", async () => {
	setSystemTime(new Date("2026-12-14T12:00:00"));
	const tool = learning();
	await tool.call({ action: "add_mistake", track: "maths", mistake: { trying: "3/4 + 1/6", said: "4/10", missed: "le dénominateur commun", confidence: 4, hint: "1/2 + 1/2 ?", recheck: "une recette" } });
	const { id } = tool.track().mistakes[0];
	await tool.call({ action: "edit_mistake", track: "maths", mistake: { id, outcome: "caught" } });
	expect(tool.left()[1]).toEqual({ sessionId: "session-1", change: { op: "edit-mistake", trackId: "maths", id, fields: { outcome: "caught" } } });
	expect(tool.track().mistakes[0]).toMatchObject({ id, at: "2026-12-14", said: "4/10", outcome: "caught" });
	await expect(tool.call({ action: "edit_mistake", track: "maths", mistake: { id, outcome: "maybe" } })).rejects.toThrow("mistake.outcome must be one of caught, hint, missed");
});

test("an unknown track names the ones there are, and the reads need no approval while a write does", async () => {
	const tool = learning();
	await expect(tool.call({ action: "read", track: "surf" })).rejects.toThrow("track must be one of maths.");
	expect(tool.session.approval("learning", { action: "list" })).toBe("read");
	expect(tool.session.approval("learning", { action: "set_next" })).toBe("write");
});

test("skill_map answers a skill-map block's JSON from the track's skills", async () => {
	const tool = learning({ tracks: [{ ...TRACK, skills: [{ name: "Fractions", level: 2, firstBucket: "hint" }] }] });
	expect(await tool.call({ action: "skill_map", track: "maths" })).toBe('Draw it with this in a ```skill-map block:\n{"topic":"Maths : de la 5e à la 2nde","subskills":[{"name":"Fractions","level":2}]}');
});

test("set_skills keeps the day-one bucket of a skill that leaves it out, and sets a new skill's from what it gives", async () => {
	const tool = learning({ tracks: [{ ...TRACK, skills: [{ name: "Fractions", level: 1, firstBucket: "stuck" }] }] });
	await tool.call({ action: "set_skills", track: "maths", skills: [{ name: "Fractions", level: 3 }, { name: "Proportionnalité", level: 2, firstBucket: "hint" }, { name: "Équations", level: 0 }] });
	expect(tool.track().skills).toEqual([
		{ name: "Fractions", level: 3, firstBucket: "stuck" },
		{ name: "Proportionnalité", level: 2, firstBucket: "hint" },
		{ name: "Équations", level: 0, firstBucket: null },
	]);
});
