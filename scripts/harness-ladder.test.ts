import { describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Apply, type Class, correctionsOf, gitRevertsOf, ladder, type LadderEvents, type LoggedCommit, readEvents, type Revert, STARTING_RUNGS, unfreezesOf } from "./harness-ladder";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-16T12:00:00Z");
const ago = (days: number) => NOW - days * DAY;

let shas = 0;
const apply = (name: Class, daysAgo: number, session = "loop-1"): Apply => ({ sha: `sha${++shas}`, at: ago(daysAgo), class: name, session, subject: `fix ${shas}` });
const revertOf = (daysAgo: number, ...undone: Apply[]): Revert => ({ at: ago(daysAgo), classes: undone.map(a => a.class), cause: "git", shas: undone.map(a => a.sha) });
const events = (partial: Partial<LadderEvents>): LadderEvents => ({ applies: [], reverts: [], unfreezes: [], ...partial });
const commit = (sha: string, daysAgo: number, parents: string[], body = ""): LoggedCommit => ({ sha, at: ago(daysAgo), parents, changes: [], sessions: [], subject: sha, body });

describe("ladder", () => {
	test("each class starts at its starting rung, unfrozen", () => {
		const state = ladder(events({}), NOW);
		for (const [name, rung] of Object.entries(STARTING_RUNGS)) expect(state.classes[name as Class]).toEqual({ rung, effective: rung, streak: 0, applies7d: 0, reverts7d: 0 });
		expect(state.frozenSince).toBeNull();
		expect(state.revertRate).toEqual({ reverts: 0, applies: 0, rate: null });
	});

	test("five clean applies in a row move a class up one rung and reset its streak", () => {
		const state = ladder(events({ applies: [20, 19, 18, 17, 16].map(days => apply("prompt", days)) }), NOW);
		expect(state.classes.prompt).toMatchObject({ rung: 2, effective: 2, streak: 0 });
	});

	test("four clean applies do not promote, nor does a fifth younger than 7 days", () => {
		expect(ladder(events({ applies: [20, 19, 18, 17].map(days => apply("lint", days)) }), NOW).classes.lint).toMatchObject({ rung: 1, streak: 4 });
		const young = ladder(events({ applies: [20, 19, 18, 17, 6].map(days => apply("lint", days)) }), NOW);
		expect(young.classes.lint).toMatchObject({ rung: 1, streak: 4, applies7d: 1 });
	});

	test("the rung never passes 2", () => {
		const state = ladder(events({ applies: [40, 39, 38, 37, 36, 30, 29, 28, 27, 26].map(days => apply("memory", days)) }), NOW);
		expect(state.classes.memory).toMatchObject({ rung: 2, streak: 0 });
	});

	test("a new feature or a removal never leaves rung 0, and the other product classes stop at rung 1", () => {
		const days = [60, 59, 58, 57, 56, 50, 49, 48, 47, 46];
		const state = ladder(events({ applies: (["feature", "removal", "qol", "copy"] as const).flatMap(name => days.map(day => apply(name, day))) }), NOW);
		expect(state.classes.feature).toMatchObject({ rung: 0, streak: 0 });
		expect(state.classes.removal).toMatchObject({ rung: 0, streak: 0 });
		expect(state.classes.qol).toMatchObject({ rung: 1, streak: 0 });
		expect(state.classes.copy).toMatchObject({ rung: 1, streak: 0 });
	});

	test("a revert moves its class down one rung, never below 0, resets its streak, and keeps the apply from being clean", () => {
		const prompts = [40, 39, 38].map(days => apply("prompt", days));
		const reverted = apply("prompt", 27);
		const code = apply("code", 27);
		const state = ladder(events({ applies: [...prompts, reverted, code], reverts: [revertOf(25, reverted), revertOf(10, code)] }), NOW);
		expect(state.classes.prompt).toMatchObject({ rung: 0, streak: 0 });
		expect(state.classes.code).toMatchObject({ rung: 0, streak: 0 });
	});

	test("two reverts within 7 days freeze every class from the second one", () => {
		const [a, b] = [apply("prompt", 30), apply("lint", 30)];
		const state = ladder(events({ applies: [a, b], reverts: [revertOf(10, a), revertOf(9, b)] }), NOW);
		expect(state.frozenSince).toBe(ago(9));
		expect(state.classes.memory).toMatchObject({ rung: 1, effective: 0 });
	});

	test("two reverts 8 days apart do not freeze", () => {
		const [a, b] = [apply("prompt", 30), apply("lint", 30)];
		expect(ladder(events({ applies: [a, b], reverts: [revertOf(18, a), revertOf(10, b)] }), NOW).frozenSince).toBeNull();
	});

	test("only an unfreeze message after the freeze lifts it", () => {
		const [a, b] = [apply("prompt", 30), apply("lint", 30)];
		const reverts = [revertOf(10, a), revertOf(9, b)];
		expect(ladder(events({ applies: [a, b], reverts, unfreezes: [{ at: ago(11) }] }), NOW).frozenSince).toBe(ago(9));
		const lifted = ladder(events({ applies: [a, b], reverts, unfreezes: [{ at: ago(8) }] }), NOW);
		expect(lifted.frozenSince).toBeNull();
		expect(lifted.classes.memory.effective).toBe(1);
	});

	test("the 7-day revert rate counts reverts over applies of the last 7 days", () => {
		const [a, b] = [apply("prompt", 3), apply("lint", 2)];
		expect(ladder(events({ applies: [a, b, apply("lint", 9)], reverts: [revertOf(1, a)] }), NOW).revertRate).toEqual({ reverts: 1, applies: 2, rate: 0.5 });
	});
});

describe("gitRevertsOf", () => {
	test("a revert of a merge counts each apply on its second-parent side", () => {
		const [a, b] = [apply("prompt", 5), apply("lint", 5)];
		const merge = commit("e1e1e1e1", 4, ["base", b.sha]);
		const revert = commit("revert1", 2, ["e1e1e1e1"], `Revert "Land"\n\nThis reverts commit e1e1e1e1, reversing\nchanges made to base.`);
		const reverts = gitRevertsOf([revert, merge], [a, b], m => (m.sha === "e1e1e1e1" ? [b.sha, a.sha, "other"] : []));
		expect(reverts).toEqual([{ at: ago(2), classes: ["lint", "prompt"], cause: "git", shas: [b.sha, a.sha] }]);
		const state = ladder(events({ applies: [a, b], reverts }), NOW);
		expect(state.classes.prompt.rung).toBe(0);
		expect(state.classes.lint.rung).toBe(0);
	});

	test("a revert names an apply by its short sha", () => {
		const a = { ...apply("memory", 5), sha: "abcdef1234567890" };
		expect(gitRevertsOf([commit("r", 1, ["x"], "This reverts commit abcdef12.")], [a], () => [])).toEqual([{ at: ago(1), classes: ["memory"], cause: "git", shas: [a.sha] }]);
	});
});

describe("correctionsOf", () => {
	test("an undo or wrong within 7 days after an apply demotes every class that session applied", () => {
		const applies = [apply("prompt", 5, "s1"), apply("prompt", 5, "s1"), apply("gate-tighten", 4, "s1"), apply("lint", 4, "s2")];
		const corrections = correctionsOf([{ session: "s1", at: ago(3), text: "That was wrong, please revert." }], applies);
		expect(corrections).toHaveLength(1);
		expect(corrections[0]?.classes.toSorted()).toEqual(["gate-tighten", "prompt"]);
		const state = ladder(events({ applies, reverts: corrections }), NOW);
		expect(state.classes.prompt.rung).toBe(0);
		expect(state.classes["gate-tighten"].rung).toBe(0);
		expect(state.classes.lint.rung).toBe(1);
	});

	test("a message 8 days after the session's applies, or without the words, is no correction", () => {
		const applies = [apply("prompt", 10, "s1")];
		expect(correctionsOf([{ session: "s1", at: ago(1), text: "undo that" }], applies)).toEqual([]);
		expect(correctionsOf([{ session: "s1", at: ago(9), text: "undoing nothing, wrongly worded" }], applies)).toEqual([]);
	});

	test("unfreeze messages are those that say unfreeze", () => {
		expect(unfreezesOf([{ session: "s1", at: 1, text: "Unfreeze it." }, { session: "s1", at: 2, text: "keep it frozen" }])).toEqual([{ at: 1 }]);
	});
});

describe("readEvents", () => {
	test("reads applies and a merge revert from a repository's main", async () => {
		const repo = realpathSync(mkdtempSync(join(tmpdir(), "harness-ladder-")));
		const run = (...args: string[]) => {
			const done = Bun.spawnSync(["git", "-C", repo, ...args], { env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
			if (done.exitCode !== 0) throw new Error(done.stderr.toString());
			return done.stdout.toString().trim();
		};
		try {
			run("init", "-q", "-b", "main");
			run("commit", "-q", "--allow-empty", "-m", "base");
			run("commit", "-q", "--allow-empty", "-m", "Tighten a rule", "-m", "Harness-Change: prompt\nOmp-Session: s1");
			run("checkout", "-q", "-b", "fix");
			await Bun.write(join(repo, "rule.ts"), "x");
			run("add", "rule.ts");
			run("commit", "-q", "-m", "Add a lint rule", "-m", "Harness-Change: lint\nOmp-Session: s2");
			run("checkout", "-q", "main");
			run("merge", "-q", "--no-ff", "-m", "Land fix", "fix");
			run("checkout", "-q", "-b", "fix2");
			await Bun.write(join(repo, "gate.ts"), "x");
			run("add", "gate.ts");
			run("commit", "-q", "-m", "Tighten a gate", "-m", "Harness-Change: gate-tighten");
			run("checkout", "-q", "main");
			run("merge", "-q", "--no-ff", "-m", "Land fix2", "-m", "Omp-Session: s3", "fix2");
			run("revert", "--no-edit", "-m", "1", "HEAD~1");
			const { applies, reverts } = await readEvents(repo, join(repo, "no-routines.json"));
			expect(applies.map(a => [a.class, a.session, a.subject]).toSorted()).toEqual([
				["gate-tighten", "s3", "Tighten a gate"],
				["lint", "s2", "Add a lint rule"],
				["prompt", "s1", "Tighten a rule"],
			]);
			expect(reverts).toMatchObject([{ classes: ["lint"], cause: "git" }]);
		} finally {
			rmSync(repo, { recursive: true, force: true });
		}
	});
});
