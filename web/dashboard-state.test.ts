import { describe, expect, test } from "bun:test";
import type { PastWire } from "../src/shared/protocol";
import type { TrustAsk } from "../src/shared/project-trust";
import { EMPTY_SPORT } from "../src/shared/sport";
import { log, measurement } from "../src/sport-fixtures";
import type { RosterHost, View } from "../src/shared/sessions";
import { type DashboardState, initialState, reduce } from "./dashboard-state";
import type { Layout } from "./routing";
import { refusedStart } from "./starts";

const layout = (panes: View[], focus = 0): Layout => ({ panes, focus, maximized: false });
const live = (sessionId: string): View => ({ sessionId, agentId: null });
const host = (id: string, cwd: string, readOnly = false): RosterHost => ({ instanceId: id, sessionId: id, cwd, control: { phase: "live", readOnly } }) as RosterHost;
const blank = (): DashboardState => initialState({ kind: "panes", layout: layout([]) });

describe("dashboard state", () => {
	test("a layout keeps the roster row of a pane that stays open, and the last row after it leaves the roster", () => {
		const open = reduce(blank(), { t: "route", route: { kind: "panes", layout: layout([live("a")]) } });
		const listed = reduce(open, { t: "roster", reset: true, hosts: [host("a", "/work")], removed: [], error: null });
		expect(listed.lastHosts.get("a")?.cwd).toBe("/work");
		const gone = reduce(listed, { t: "roster", reset: false, hosts: [], removed: ["a"], error: null });
		expect(gone.hosts).toEqual([]);
		expect(gone.lastHosts.get("a")?.cwd).toBe("/work");
		const closed = reduce(gone, { t: "route", route: { kind: "panes", layout: layout([]) } });
		expect(closed.lastHosts.size).toBe(0);
	});

	test("a paired machine's row keeps its pane's last row and takes its models, as this computer's own does", () => {
		const id = "studio~one";
		const remote = { ...host(id, "/work"), machine: { id: "studio", name: "Studio", lastSeenAt: null, os: null } } as RosterHost;
		const open = reduce(blank(), { t: "route", route: { kind: "panes", layout: layout([live(id)]) } });
		const listed = reduce(open, { t: "roster", reset: true, hosts: [remote], removed: [], error: null });
		expect(listed.hosts).toEqual([]);
		expect(listed.lastHosts.get(id)?.cwd).toBe("/work");
		const models = reduce(listed, { t: "models", instanceId: id, models: [], error: null });
		expect(models.models.get(id)).toEqual({ data: { models: [] }, error: null });
		expect(reduce(listed, { t: "models", instanceId: "studio~gone", models: [], error: null }).models.has("studio~gone")).toBe(false);
	});

	test("a past delta after the list was sorted replaces the row it names, so no row shows twice or goes missing", () => {
		const row = (sessionId: string, modifiedAt: number) => ({ sessionId, modifiedAt, cwd: "/work", workspace: null }) as unknown as PastWire;
		const listed = reduce(blank(), { t: "past", reset: true, sessions: [row("old", 1), row("new", 2)], removed: [], home: "/home/me" });
		const updated = reduce(listed, { t: "past", reset: false, sessions: [row("old", 3)], removed: [], home: "/home/me" });
		expect(updated.past.map(session => session.sessionId)).toEqual(["old", "new"]);
	});

	test("a past row shows its directory and its workspace's from home as the server does, which the message leaves out", () => {
		const row = { sessionId: "s", modifiedAt: 1, cwd: "/home/me/code/app-wt", workspace: "/home/me/code/app" } as unknown as PastWire;
		const outside = { sessionId: "t", modifiedAt: 0, cwd: "/srv/app", workspace: null } as unknown as PastWire;
		const listed = reduce(blank(), { t: "past", reset: true, sessions: [row, outside], removed: [], home: "/home/me" });
		expect(listed.past.map(({ cwdDisplay, workspace }) => ({ cwdDisplay, workspace }))).toEqual([
			{ cwdDisplay: "~/code/app-wt", workspace: { cwd: "/home/me/code/app", cwdDisplay: "~/code/app" } },
			{ cwdDisplay: "/srv/app", workspace: null },
		]);
	});

	test("a roster delta replaces or adds the rows it names, drops the removed, and leaves the rest as the same objects; a reset replaces them all", () => {
		const [a, b] = [host("a", "/work"), host("b", "/other")];
		const listed = reduce(blank(), { t: "roster", reset: true, hosts: [a, b], removed: [], error: null });
		const moved = host("a", "/moved");
		const delta = reduce(listed, { t: "roster", reset: false, hosts: [moved, host("c", "/new")], removed: ["b"], error: "registry down" });
		expect(delta.hosts.map(row => row.cwd)).toEqual(["/moved", "/new"]);
		expect(delta.hosts[0]).toBe(moved);
		expect(delta.rosterError).toBe("registry down");
		const untouched = reduce(listed, { t: "roster", reset: false, hosts: [], removed: [], error: null });
		expect(untouched.hosts[0]).toBe(a);
		expect(untouched.hosts[1]).toBe(b);
		const again = reduce(delta, { t: "roster", reset: true, hosts: [b], removed: [], error: null });
		expect(again.hosts).toEqual([b]);
	});

	test("a read-only session stays off the roster until it gains control", () => {
		const listed = reduce(blank(), { t: "roster", reset: true, hosts: [host("a", "/work"), host("b", "/watch", true)], removed: [], error: null });
		expect(listed.hosts.map(row => row.instanceId)).toEqual(["a"]);
		const granted = reduce(listed, { t: "roster", reset: false, hosts: [host("b", "/watch")], removed: [], error: null });
		expect(granted.hosts.map(row => row.instanceId)).toEqual(["a", "b"]);
	});

	test("a live session's model list is kept without a pane and goes when the session leaves the roster", () => {
		const listed = reduce(blank(), { t: "roster", reset: true, hosts: [host("s1", "/work")], removed: [], error: null });
		const answered = reduce(listed, { t: "models", instanceId: "s1", models: [], error: null });
		expect(answered.models.get("s1")).toEqual({ data: { models: [] }, error: null });
		const stranger = reduce(answered, { t: "models", instanceId: "ended", models: [], error: null });
		expect(stranger.models.has("ended")).toBe(false);
		const gone = reduce(answered, { t: "roster", reset: false, hosts: [], removed: ["s1"], error: null });
		expect(gone.models.has("s1")).toBe(false);
	});

	test("the same panes stay the same objects, and a layout that names them again changes nothing", () => {
		const view = live("a");
		const open = reduce(blank(), { t: "route", route: { kind: "panes", layout: layout([view]) } });
		const renamed = reduce(open, { t: "route", route: { kind: "panes", layout: layout([live("a")], 0) } });
		expect(renamed).toBe(open);
		const focused = reduce(open, { t: "route", route: { kind: "panes", layout: layout([live("a"), live("b")], 1) } });
		expect(focused.layout.panes[0]).toBe(open.layout.panes[0]);
	});

	test("a start's answer settles it and names the session it started, and an answer to no start changes nothing", () => {
		const fork = { kind: "fork", view: { sessionId: "s", agentId: null }, itemId: "u", point: { entryId: "e", prefill: true } } as const;
		const waiting = reduce(blank(), { t: "start", reqId: 1, op: fork });
		const started = reduce(waiting, { t: "started", reqId: 1, result: { ok: true, instanceId: "i", sessionId: "s2", workspace: "/work", prompt: "hello" } });
		expect(started.started).toEqual({ instanceId: "i", workspace: "/work" });
		expect(started.starts.size).toBe(0);
		expect(reduce(blank(), { t: "started", reqId: 9, result: { ok: true, instanceId: "z", sessionId: "z", workspace: "/", prompt: null } })).toEqual(blank());
	});

	test("a start refused for untrusted project code keeps its error and asks with its op, until the dialog closes or the start is sent again", () => {
		const resume = { kind: "resume", sessionId: "s" } as const;
		const trust: TrustAsk = { root: "/repo", rootDisplay: "/repo", code: [{ kind: "tool", id: ".omp/tools/t.ts", name: ".omp/tools/t.ts", hash: "h", change: "new" }] };
		const refused = reduce(reduce(blank(), { t: "start", reqId: 1, op: resume }), { t: "started", reqId: 1, result: { ok: false, error: "not trusted", trust } });
		expect(refusedStart(refused.starts)).toEqual({ reqId: 1, op: resume, trust });
		expect(refusedStart(reduce(refused, { t: "route", route: { kind: "panes", layout: layout([live("a")]) } }).starts)).toEqual({ reqId: 1, op: resume, trust });
		const closed = reduce(refused, { t: "trust-dismiss", reqId: 1 });
		expect(refusedStart(closed.starts)).toBeNull();
		expect(closed.starts.get(1)).toEqual({ op: resume, phase: "failed", error: "not trusted" });
		expect(reduce(closed, { t: "trust-dismiss", reqId: 1 })).toBe(closed);
		expect(refusedStart(reduce(refused, { t: "start", reqId: 2, op: resume }).starts)).toBeNull();
	});

	test("a move refused for untrusted project code asks with its op, and a move the session took leaves no failure", () => {
		const move = { kind: "move", view: live("a"), path: "/other" } as const;
		const trust: TrustAsk = { root: "/other", rootDisplay: "/other", code: [{ kind: "land-config", id: ".omp/land.json", name: ".omp/land.json", hash: "h", change: "new" }] };
		const refused = reduce(reduce(blank(), { t: "start", reqId: 1, op: move }), { t: "moved", reqId: 1, result: { ok: false, error: "not trusted", trust } });
		expect(refusedStart(refused.starts)).toEqual({ reqId: 1, op: move, trust });
		const moved = reduce(reduce(refused, { t: "start", reqId: 2, op: move }), { t: "moved", reqId: 2, result: { ok: true } });
		expect(moved.starts.size).toBe(0);
	});

	test("a pin shows before the server answers, one that changes nothing keeps the state, and the server's pins replace them", () => {
		const listed = reduce(blank(), { t: "pins", sessionIds: ["s1"] });
		const pinned = reduce(listed, { t: "pin", change: { op: "pin", sessionIds: ["s2"] } });
		expect(pinned.pins).toEqual(["s1", "s2"]);
		expect(reduce(pinned, { t: "pin", change: { op: "unpin", sessionIds: ["s3"] } })).toBe(pinned);
		expect(reduce(pinned, { t: "pins", sessionIds: ["s2"] }).pins).toEqual(["s2"]);
	});

	test("a session is ending from the page's ask until the server answers, and asking twice changes nothing", () => {
		const ending = reduce(blank(), { t: "end", instanceId: "a" });
		expect([...ending.ending.keys()]).toEqual(["a"]);
		expect(reduce(ending, { t: "end", instanceId: "a" })).toBe(ending);
		const both = reduce(ending, { t: "end", instanceId: "b" });
		expect([...reduce(both, { t: "ended", instanceId: "a" }).ending.keys()]).toEqual(["b"]);
		expect(reduce(ending, { t: "ended", instanceId: "b" })).toBe(ending);
	});

	test("a session ended from a page keeps the page, and one ended from the panes leaves no cover", () => {
		const page = { kind: "page", page: { kind: "board" } } as const;
		const onPage = reduce(reduce(blank(), { t: "route", route: page }), { t: "end", instanceId: "a" });
		expect(reduce(onPage, { t: "end-success", instanceId: "a", listed: ["a"] }).cover).toEqual(page);
		const onPanes = reduce(reduce(blank(), { t: "route", route: { kind: "panes", layout: layout([live("a")]) } }), { t: "end", instanceId: "a" });
		expect(reduce(onPanes, { t: "end-success", instanceId: "a", listed: ["a"] }).cover).toBeNull();
	});

	test("a stored module's state is null until the server first sends it, then the latest one sent", () => {
		expect(blank().modules.sport).toBeNull();
		const sent = { ...EMPTY_SPORT, metrics: [{ id: "max", label: "Max", unit: "kg", better: "higher" as const }] };
		expect(reduce(blank(), { t: "module", id: "sport", value: sent }).modules.sport).toBe(sent);
	});

	test("why the routines' queued runs wait shows with the routines, and goes once the server sends none", () => {
		const reason = "Memory pressure is critical, so unattended work waits until it eases.";
		const held = reduce(blank(), { t: "routines", routines: [], held: reason });
		expect(held.held).toBe(reason);
		expect(reduce(held, { t: "routines", routines: [], held: null }).held).toBeNull();
	});

	test("a module change shows at once whole, and a refused one shows none of it", () => {
		const loaded = reduce(blank(), { t: "module", id: "sport", value: EMPTY_SPORT });
		const done = log("a", "2026-11-17");
		expect(reduce(loaded, { t: "module-change", id: "sport", change: [{ op: "add-log", log: done }] }).modules.sport?.log).toEqual([done]);
		expect(reduce(loaded, { t: "module-change", id: "sport", change: [{ op: "add-log", log: done }, { op: "add-measurement", measurement: measurement("m", "max", 117, "2026-11-17") }] })).toBe(loaded);
	});
});
