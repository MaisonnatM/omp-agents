import { describe, expect, test } from "bun:test";
import type { PastSession } from "../src/shared/sessions";
import { pastStatus } from "./labels";

const past = (change: Partial<PastSession>): PastSession => ({ sessionId: "s", cwd: "/w", source: "omp", pullRequests: [], interrupted: false, ended: null, ...change }) as PastSession;

describe("pastStatus", () => {
	test("says why the dashboard ended a session, after its tool for a foreign one", () => {
		expect(pastStatus(past({ ended: "idle" }))).toBe("Read-only · ended when idle");
		expect(pastStatus(past({ source: "codex", ended: "user" }))).toBe("Read-only · Codex · ended by you");
	});

	test("a session with no recorded end, or an unknown one, shows no cause", () => {
		expect(pastStatus(past({}))).toBe("Read-only");
		expect(pastStatus(null)).toBe("Read-only");
	});
});
