import { describe, expect, test } from "bun:test";
import { fromPartial } from "@total-typescript/shoehorn";
import type { PullRequestList, PullRequestSummary } from "../shared/github";
import { applyProjectChange, type ProjectChange, type ProjectList, type ProjectStep } from "../shared/projects";
import type { RosterHost } from "../shared/sessions";
import { DASHBOARD_PROMPT_PREFIX } from "../shared/transcript";
import { KeepGoing } from "./keep-going";

const NOW = Date.parse("2026-12-01T10:00:00.000Z");
const PR = { owner: "acme", repo: "app", number: 12 };

const listOf = (state: PullRequestSummary["state"]): PullRequestList => ({
	repos: [{ owner: "acme", repo: "app", cwds: ["/w"], pullRequests: [fromPartial<PullRequestSummary>({ ...PR, state })] }],
	unmatched: [],
});

const STEPS: ProjectStep[] = [
	{ id: "s1", text: "Schema", done: false, sessionId: "me" },
	{ id: "s2", text: "Backfill", done: false, sessionId: "other" },
	{ id: "s3", text: "Cut over", done: false },
	{ id: "s3a", text: "Flip", done: false, parentId: "s3" },
];

function setup({ keepGoing = true, active = true, steps = STEPS, link = "submitted" as "submitted" | "worked", promptFails = false } = {}) {
	let list: ProjectList = { projects: [{ id: "p1", name: "Migration", goal: "", steps, decisions: [], log: [], sessionIds: ["me", "other"], createdAt: "2026-11-20T10:00:00.000Z", ...(keepGoing ? { keepGoing } : {}) }] };
	const prompts: [string, string][] = [];
	const hosts = [
		fromPartial<RosterHost>({ sessionId: "me", pullRequests: [{ ...PR, link }] }),
		fromPartial<RosterHost>({ sessionId: "other", pullRequests: [] }),
	];
	const keepGoingRun = new KeepGoing({
		projects: () => list,
		hosts: () => hosts,
		apply: (change: ProjectChange) => {
			const next = applyProjectChange(list, change);
			if ("error" in next) throw new Error(next.error);
			list = next.ok;
		},
		prompt: async (sessionId, text) => {
			if (promptFails) throw new Error("omp exited");
			prompts.push([sessionId, text]);
		},
		active: () => active,
		now: () => NOW,
	});
	return { keepGoing: keepGoingRun, prompts, project: () => list.projects[0] };
}

describe("Keep going", () => {
	test("a pull request turning ready for review claims the next free step for its session, logs it, and prompts the session once", () => {
		const { keepGoing, prompts, project } = setup();
		expect(keepGoing.wanted()).toBe(true);
		keepGoing.learn(listOf("draft"));
		keepGoing.learn(listOf("open"));
		keepGoing.learn(listOf("open"));
		expect(project()?.steps.filter(step => step.sessionId === "me").map(step => step.id)).toEqual(["s1", "s3a"]);
		expect(project()?.log.at(-1)).toEqual({ at: new Date(NOW).toISOString(), sessionId: "me", text: "Keep going: acme/app#12 is ready for review, so this session took step 3.1, Flip." });
		expect(prompts).toHaveLength(1);
		expect(prompts[0]?.[0]).toBe("me");
		expect(prompts[0]?.[1]).toStartWith(`${DASHBOARD_PROMPT_PREFIX} `);
		expect(prompts[0]?.[1]).toContain("step 3.1: Flip");
	});

	test("acts only on draft to ready: a pull request first seen open, or one merged, hands nothing", () => {
		const { keepGoing, prompts } = setup();
		keepGoing.learn(listOf("open"));
		keepGoing.learn(listOf("merged"));
		keepGoing.learn(listOf("open"));
		expect(prompts).toEqual([]);
	});

	test("does nothing while the switch is off, on a server that does not own the work, when no step is free, or for a session that only worked on the pull request", () => {
		for (const options of [{ keepGoing: false }, { active: false }, { steps: STEPS.slice(0, 2) }, { link: "worked" as const }]) {
			const { keepGoing, prompts, project } = setup(options);
			const before = project();
			keepGoing.learn(listOf("draft"));
			keepGoing.learn(listOf("open"));
			expect(prompts).toEqual([]);
			expect(project()).toBe(before);
		}
	});

	test("logs on the project when the session cannot be told, keeping the claim", async () => {
		const { keepGoing, project } = setup({ promptFails: true });
		keepGoing.learn(listOf("draft"));
		keepGoing.learn(listOf("open"));
		await Bun.sleep(0);
		expect(project()?.steps.find(step => step.id === "s3a")?.sessionId).toBe("me");
		expect(project()?.log.at(-1)?.text).toBe("Keep going could not tell this session to start step 3.1: omp exited");
	});

	test("is not wanted while the switch is off", () => {
		expect(setup({ keepGoing: false }).keepGoing.wanted()).toBe(false);
	});
});
