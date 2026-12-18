import { describe, expect, test } from "bun:test";
import { runningDuplicate } from "./duplicate-session";

const host = (sessionName: string | null, cwd = "/r/website", workspace: string | null = null, firstPrompt?: string) => ({ sessionName, cwd, cwdDisplay: cwd.replace("/r/", "~/r/"), workspace: workspace === null ? null : { cwd: workspace, cwdDisplay: workspace }, ...(firstPrompt === undefined ? {} : { firstPrompt }) });

describe("runningDuplicate", () => {
	test("finds a running session whose title is the prompt, ignoring case and spacing", () => {
		const twin = host("do you have access to my x account ?");
		expect(runningDuplicate("Do you have access  to my X account ?", "/r/website", [host("Other"), twin])).toBe(twin);
	});

	test("finds one whose cut title starts the prompt", () => {
		const twin = host("Rework page section for the pricing…");
		expect(runningDuplicate("Rework page section for the pricing page with the new cards", "/r/website", [twin])).toBe(twin);
	});

	test("finds one started with the prompt whose title omp rewrote, by its displayed directory", () => {
		const twin = host("Check for duplicate sessions", "/r/website", null, "Smoke check for duplicate sessions: reply ok and stop");
		expect(runningDuplicate("Smoke check for duplicate sessions: reply ok and stop", "~/r/website", [twin])).toBe(twin);
	});

	test("finds one whose title is the prompt's first line, however short", () => {
		const twin = host("Fix CI");
		expect(runningDuplicate("  Fix CI\n\nThe website pull request fails on lint.", "/r/website", [twin])).toBe(twin);
	});

	test("finds one started with a prompt whose first line is the prompt's, whatever its title", () => {
		const twin = host("Duplicate sessions smoke check", "/r/website", null, "Please reply ok and stop: a duplicate sessions check\nUse no tools.");
		expect(runningDuplicate("please reply OK and stop: a duplicate sessions check\nThen list the files.", "/r/website", [twin])).toBe(twin);
	});

	test("ignores a short first line two prompts share", () => {
		expect(runningDuplicate("Context:\nFix the login page.", "/r/website", [host("Login fix", "/r/website", null, "Context:\nFix the sign-up page.")])).toBeNull();
	});

	test("counts a session in a worktree of the workspace", () => {
		const twin = host("Drive hey-api fork plan to done", "/r/hey-api-wt/plan", "/r/hey-api");
		expect(runningDuplicate("Drive hey-api fork plan to done", "/r/hey-api", [twin])).toBe(twin);
	});

	test("ignores another workspace, a short title that only starts the prompt, and an empty prompt", () => {
		expect(runningDuplicate("Drive hey-api fork plan to done", "/r/website", [host("Drive hey-api fork plan to done", "/r/hey-api")])).toBeNull();
		expect(runningDuplicate("Fix CI on the website pull request", "/r/website", [host("Fix CI")])).toBeNull();
		expect(runningDuplicate("  ", "/r/website", [host("")])).toBeNull();
	});
});
