import { describe, expect, test } from "bun:test";
import type { BackgroundJob } from "../src/shared/jobs";
import { jobsOf, setJobs } from "./jobs-store";

const job = (id: string, state: BackgroundJob["state"] = "running"): BackgroundJob => ({ id, command: "bun test", startedAt: 1, endedAt: null, state, lines: [] });

describe("jobs store", () => {
	test("a jobs message keeps each session's list while its jobs read the same, and empties a session it leaves out", () => {
		setJobs({ a: [job("bg_1")], b: [job("bg_2")] });
		const [a, b] = [jobsOf("a"), jobsOf("b")];
		setJobs({ a: [job("bg_1")], b: [job("bg_2", "done")] });
		expect(jobsOf("a")).toBe(a);
		expect(jobsOf("b")).not.toBe(b);
		expect(jobsOf("b")[0]?.state).toBe("done");
		setJobs({ b: [job("bg_2", "done")] });
		expect(jobsOf("a")).toEqual([]);
	});
});
