import { describe, expect, test } from "bun:test";
import type { MachineView } from "../src/shared/machines";
import { draftPlace, machineChoices } from "./new-session-place";

const studio: MachineView = { id: "studio", name: "Studio", url: "https://studio.example", state: { kind: "online" }, workspaces: [{ cwd: "/Users/studio/code/app", cwdDisplay: "~/code/app" }] };
const here = { cwd: "~/code/webapp", workspaces: [{ cwd: "/Users/me/code/webapp", cwdDisplay: "~/code/webapp" }] };

describe("the draft's machine menu", () => {
	test("offers an online machine and says why each other one cannot take a session", () => {
		const machines: MachineView[] = [studio, { ...studio, id: "mini", name: "Mini", state: { kind: "offline", lastSeenAt: null } }, { ...studio, id: "old", name: "Old", state: { kind: "needs-update" } }];
		expect(machineChoices(machines)).toEqual([
			{ id: "studio", name: "Studio", reason: null },
			{ id: "mini", name: "Mini", reason: "Mini is offline" },
			{ id: "old", name: "Old", reason: "Old runs an incompatible version of omp-agents; update it to open its sessions" },
		]);
	});
});

describe("where a draft starts", () => {
	test("on a machine, it lists that machine's own workspaces, starts in its first, and keeps this computer's disk out", () => {
		const place = draftPlace(here, { machine: studio, cwd: null });
		expect(place).toMatchObject({ machine: { id: "studio", name: "Studio" }, cwd: "~/code/app", workspaces: studio.workspaces, note: null });
		expect([place.creates, place.branches, place.skill, place.schedulable, place.dictates]).toEqual([false, false, false, false, false]);
	});

	test("on a machine with no workspace, or offline, it says why it cannot start", () => {
		expect(draftPlace(here, { machine: { ...studio, workspaces: [] }, cwd: null })).toMatchObject({ cwd: null, note: "Pick a directory on Studio." });
		expect(draftPlace(here, { machine: { ...studio, state: { kind: "offline", lastSeenAt: null } }, cwd: "~/x" }).note).toBe("Studio is offline");
	});

	test("on this computer, it keeps the directory and everything a local start does", () => {
		expect(draftPlace(here, null)).toEqual({ machine: null, ...here, creates: true, branches: true, skill: true, schedulable: true, dictates: true, note: null });
	});
});
