import { describe, expect, test } from "bun:test";
import { fromPartial } from "@total-typescript/shoehorn";
import { applyRoutine, type Routine, type RoutineChange, type RoutineSpec } from "../routines";
import type { RosterHost } from "../shared/sessions";
import { SessionRoutines } from "./session-routines";

const OURS = "/repos/app";
const THEIRS = "/repos/other";
const NOW = Date.parse("2026-12-16T12:00:00Z");
const DAY = 86_400_000;

/** The routine tools over `own` and another Workspace's routine, whose run started the calling session when `fromRun` says so. */
function setup(own: RoutineSpec[] = [], { fromRun = false } = {}) {
	const hosts = [fromPartial<RosterHost>({ instanceId: "i1", sessionId: "s-i1", cwd: `${OURS}-wt/feature` })];
	const theirs: RoutineSpec = { id: "theirs", workspace: THEIRS, name: "Theirs", schedules: [{ kind: "every", minutes: 60 }], triggers: [], task: { kind: "prompt", prompt: "Look." }, enabled: true, expiresAt: null };
	let routines: Routine[] = [theirs, ...own].reduce<Routine[]>((list, routine) => applyRoutine(list, { op: "save", routine }, 1), []);
	if (fromRun) routines = routines.map(routine => (routine.id === "theirs" ? { ...routine, runs: [{ at: 1, outcome: { kind: "started", sessionId: "s-i1" }, errors: [], triggeredBy: [] }] } : routine));
	const changes: RoutineChange[] = [];
	const tools = new SessionRoutines({
		hosts: () => hosts,
		workspaceOf: async cwd => (cwd.startsWith(OURS) ? OURS : cwd),
		routines: () => routines,
		apply: change => {
			changes.push(change);
			routines = applyRoutine(routines, change, 2);
		},
		now: () => NOW,
	});
	const call = (name: string, args: Record<string, unknown>, caller = "i1") =>
		tools
			.join(caller)
			.rpc.tools.find(tool => tool.name === name)!
			.execute(args, { toolCallId: "c1", signal: new AbortController().signal });
	const fields = { name: "Nightly triage", enabled: false, schedules: [{ kind: "every", minutes: 1440 }], triggers: [], task: { kind: "prompt", prompt: "Triage the issues." }, launch: null };
	return { call, changes, fields, routines: () => routines };
}

describe("the routine tools", () => {
	test("save_routine adds a routine to the Workspace of the session's worktree, and changes it by id", async () => {
		const { call, fields, routines } = setup();
		await call("save_routine", { ...fields, id: null });
		const added = routines().find(routine => routine.name === "Nightly triage")!;
		expect(added).toMatchObject({ workspace: OURS, enabled: false, expiresAt: null, task: { kind: "prompt", prompt: "Triage the issues." } });
		expect(added.launch).toBeUndefined();

		await call("save_routine", { ...fields, id: added.id, enabled: true, launch: { model: { provider: "anthropic", id: "claude" }, thinking: "high", skill: null } });
		expect(routines().find(routine => routine.id === added.id)).toMatchObject({ workspace: OURS, enabled: true, launch: { model: { provider: "anthropic", id: "claude" }, thinking: "high", skill: null } });
	});

	test("refuses to change or delete a routine of another Workspace, changing nothing, and lists this Workspace's routines", async () => {
		const { call, changes, fields } = setup();
		await call("save_routine", { ...fields, id: null });
		changes.length = 0;
		const listed = /No routine of this Workspace has the id (theirs|nope|)\.\nThe routines of \/repos\/app:\n- [\w-]+: Nightly triage \(disabled\)$/;
		expect(call("save_routine", { ...fields, id: "theirs" })).rejects.toThrow(listed);
		expect(call("delete_routine", { id: "theirs" })).rejects.toThrow(listed);
		expect(call("delete_routine", { id: "nope" })).rejects.toThrow(listed);
		expect(await call("delete_routine", { id: "" })).toMatch(/^The routines of \/repos\/app:\n- [\w-]+: Nightly triage \(disabled\)$/);
		await Promise.resolve();
		expect(changes).toEqual([]);
	});

	test("delete_routine deletes a routine of the session's Workspace", async () => {
		const { call, fields, routines } = setup();
		await call("save_routine", { ...fields, id: null });
		const { id } = routines().find(routine => routine.workspace === OURS)!;
		expect(await call("delete_routine", { id })).toBe(`Deleted routine "Nightly triage".\n${OURS} has no routines.`);
		expect(routines().map(routine => routine.id)).toEqual(["theirs"]);
	});

	test("refuses a routine that is not valid, and a caller not listed yet", async () => {
		const { call, fields } = setup();
		expect(call("save_routine", { ...fields, id: null, schedules: [], triggers: [] })).rejects.toThrow("The routine is not valid");
		expect(call("save_routine", { ...fields, id: null }, "i9")).rejects.toThrow("This session is not listed yet");
	});

	test("a session the user started may save a routine that expires, and a change keeps its expiry", async () => {
		const { call, fields, routines } = setup();
		expect(await call("save_routine", { ...fields, id: null, expires_in_days: 30 })).toMatch(/^Saved routine "Nightly triage" \(id [\w-]+\) in \/repos\/app, disabled, expires 2027-01-15\.\n/);
		const added = routines().find(routine => routine.workspace === OURS)!;
		expect(added.expiresAt).toBe(NOW + 30 * DAY);
		await call("save_routine", { ...fields, id: added.id, enabled: true });
		expect(routines().find(routine => routine.id === added.id)).toMatchObject({ enabled: true, expiresAt: NOW + 30 * DAY });
		expect(call("save_routine", { ...fields, id: null, expires_in_days: 0 })).rejects.toThrow("`expires_in_days` is a whole number of days");
	});

	test("a routine run's session adds a routine only with an expiry of 1 to 14 days, which may be enabled", async () => {
		const { call, changes, fields, routines } = setup([], { fromRun: true });
		const listed = /\n\/repos\/app has no routines\.$/;
		expect(call("save_routine", { ...fields, id: null })).rejects.toThrow(/^A routine run's session adds only routines that expire: pass `expires_in_days` from 1 to 14\./);
		expect(call("save_routine", { ...fields, id: null, expires_in_days: null })).rejects.toThrow(listed);
		expect(call("save_routine", { ...fields, id: null, expires_in_days: 15 })).rejects.toThrow(/^A routine run's session saves routines that expire within 14 days/);
		await Promise.resolve();
		expect(changes).toEqual([]);
		await call("save_routine", { ...fields, id: null, enabled: true, expires_in_days: 14 });
		expect(routines().find(routine => routine.workspace === OURS)).toMatchObject({ enabled: true, expiresAt: NOW + 14 * DAY });
	});

	test("a routine run's session adds no 4th routine that has not expired to a Workspace", async () => {
		const expired: RoutineSpec = { id: "expired", workspace: OURS, name: "Expired", schedules: [{ kind: "every", minutes: 60 }], triggers: [], task: { kind: "prompt", prompt: "Look." }, enabled: true, expiresAt: NOW - 1 };
		const { call, fields, routines } = setup([expired], { fromRun: true });
		for (const name of ["One", "Two", "Three"]) await call("save_routine", { ...fields, name, id: null, expires_in_days: 1 });
		expect(call("save_routine", { ...fields, name: "Four", id: null, expires_in_days: 1 })).rejects.toThrow(/^This Workspace already has 3 routines that expire: delete one, or wait for one to expire, before you add another\.\nThe routines of \/repos\/app:\n/);
		await Promise.resolve();
		expect(routines().filter(routine => routine.workspace === OURS).map(routine => routine.name)).toEqual(["Expired", "One", "Two", "Three"]);
		const one = routines().find(routine => routine.name === "One")!;
		await call("save_routine", { ...fields, name: "One again", id: one.id });
		expect(routines().find(routine => routine.id === one.id)).toMatchObject({ name: "One again", expiresAt: NOW + DAY });
	});

	test("a routine run's session changes and deletes only routines that expire", async () => {
		const stays: RoutineSpec = { id: "stays", workspace: OURS, name: "Stays", schedules: [{ kind: "every", minutes: 60 }], triggers: [], task: { kind: "prompt", prompt: "Look." }, enabled: true, expiresAt: null };
		const { call, changes, fields, routines } = setup([stays], { fromRun: true });
		const rule = /^A routine run's session (changes|deletes) only routines that expire, and this one stays until the user deletes it\.\nThe routines of \/repos\/app:\n- stays: Stays$/;
		expect(call("delete_routine", { id: "stays" })).rejects.toThrow(rule);
		expect(call("save_routine", { ...fields, id: "stays", expires_in_days: 3 })).rejects.toThrow(rule);
		await Promise.resolve();
		expect(changes).toEqual([]);
		await call("save_routine", { ...fields, id: null, expires_in_days: 3 });
		const added = routines().find(routine => routine.name === "Nightly triage")!;
		expect(await call("delete_routine", { id: added.id })).toBe(`Deleted routine "Nightly triage".\nThe routines of ${OURS}:\n- stays: Stays`);
	});

	test("save_routine gives a new webhook a token of its own, and keeps the stored one when the routine is saved again", async () => {
		const { call, fields, routines } = setup();
		await call("save_routine", { ...fields, id: null, triggers: [{ kind: "webhook", token: "picked-by-the-agent" }] });
		const added = routines().find(routine => routine.workspace === OURS)!;
		const [trigger] = added.triggers;
		expect(trigger?.kind).toBe("webhook");
		expect(trigger && "token" in trigger ? trigger.token : null).toMatch(/^[A-Za-z0-9_-]{43}$/);
		await call("save_routine", { ...fields, id: added.id, triggers: [{ kind: "webhook" }, { kind: "slack" }] });
		expect(routines().find(routine => routine.id === added.id)?.triggers).toEqual([trigger, { kind: "slack" }]);
	});
});
