import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, test } from "bun:test";
import type { CheckState } from "../src/shared/github";
import type { AgentRow, AgentStatus, HostStatus, PastSession, RosterHost, ScheduledCheck, UnreadTurn, View } from "../src/shared/sessions";
import type { Project } from "../src/shared/projects";
import type { MachineView } from "../src/shared/machines";
import { defaultCwd, discoverableSessions, latestSession, listedViews, listWorkspaces, machineGroups, machineProjects, projectGroups, rosterFolders, rowPlacement, searchSessions, sidebarSessions, waitingCount, workspaceGroups, workspaceSession, workspaceSwitch } from "./sessions";

const host = (sessionId: string, cwd: string) => fromPartial<RosterHost>({ instanceId: `i-${sessionId}`, sessionId, cwd, agents: [], turnWaits: false, scheduledCheck: null });
const subagents = (...statuses: AgentStatus[]): AgentRow[] => statuses.map(status => fromPartial<AgentRow>({ status }));
const past = (sessionId: string, cwd: string, interrupted: boolean) => ({ sessionId, cwd, interrupted }) as PastSession;
const ids = (rows: { sessionId: string }[]) => rows.map(row => row.sessionId);
const none = new Set<string>();

describe("discoverableSessions", () => {
	test("hides temporary roots and descendants but keeps lookalikes and directories named tmp elsewhere", () => {
		const paths = [
			"/tmp",
			"/tmp/",
			"/tmp/build",
			"/tmp/build/nested/",
			"/private/tmp",
			"/private/tmp/",
			"/private/tmp/build",
			"/private/tmp/build/nested/",
			"/tmp-workspace",
			"/private/tmp-workspace",
			"/home/user/tmp",
			"/home/user/tmp/workspace/",
			"",
		];
		const hosts = paths.map((cwd, index) => host(`h${index}`, cwd));
		const sessions = paths.map((cwd, index) => past(`p${index}`, cwd, index % 2 === 0));
		const visible = discoverableSessions(hosts, sessions, none);
		expect(visible.hosts.map(row => row.cwd)).toEqual(["/tmp-workspace", "/private/tmp-workspace", "/home/user/tmp", "/home/user/tmp/workspace/", ""]);
		expect(visible.past.map(row => row.cwd)).toEqual(["/tmp-workspace", "/private/tmp-workspace", "/home/user/tmp", "/home/user/tmp/workspace/", ""]);
	});

	test("a hidden workspace hides its own sessions, not those of the directories inside it", () => {
		const hosts = [host("a", "/home/user/app"), host("b", "/home/user/app/web"), host("c", "/home/user/other")];
		expect(discoverableSessions(hosts, [], new Set(["/home/user/app"])).hosts.map(row => row.cwd)).toEqual(["/home/user/app/web", "/home/user/other"]);
		expect(workspaceSwitch("/home/user/other", "/home/user/app", new Set(["/home/user/app"]))).toBeNull();
	});

	test("hidden sessions stay out of pinned and interrupted lists without losing saved rows", () => {
		const hosts = [host("hidden-live", "/tmp/job"), host("pinned-live", "~/workspace"), host("running", "~/workspace")];
		const sessions = [
			past("hidden-interrupted", "/private/tmp/job", true),
			past("hidden-ended", "/tmp/", false),
			past("pinned-interrupted", "~/workspace", true),
			past("pinned-ended", "~/workspace", false),
			past("interrupted", "~/workspace", true),
			past("ended", "~/workspace", false),
		];
		const visible = discoverableSessions(hosts, sessions, none);
		const lists = sidebarSessions(
			visible.hosts,
			visible.past,
			null,
			new Set(["hidden-live", "hidden-interrupted", "hidden-ended", "pinned-live", "pinned-ended", "pinned-interrupted"]),
		);
		expect(ids(lists.pinned.hosts)).toEqual(["pinned-live"]);
		expect(ids(lists.pinned.past)).toEqual(["pinned-interrupted", "pinned-ended"]);
		expect(ids(lists.running)).toEqual(["running"]);
		expect(ids(lists.interrupted)).toEqual(["interrupted"]);
		expect(ids(lists.ended)).toEqual(["ended"]);
		expect(ids(hosts)).toEqual(["hidden-live", "pinned-live", "running"]);
		expect(ids(sessions)).toEqual(["hidden-interrupted", "hidden-ended", "pinned-interrupted", "pinned-ended", "interrupted", "ended"]);
		expect(visible.hosts[0]).toBe(hosts[1]);
		expect(visible.past[0]).toBe(sessions[2]);
	});

	test("a temp cwd is not a workspace switch", () => {
		for (const cwd of ["/tmp", "/tmp/", "/tmp/job", "/private/tmp", "/private/tmp/", "/private/tmp/job", "/var/folders/wj/x/T/tmp.a", "/private/var/folders/wj/x/T/tmp.a"]) {
			expect(workspaceSwitch("~/app", cwd, none)).toBeNull();
		}
		expect(workspaceSwitch("~/app", "/tmp-workspace", none)).toBe("/tmp-workspace");
		expect(workspaceSwitch("~/app", "/var/foldersx", none)).toBe("/var/foldersx");
		expect(workspaceSwitch("~/app", "~/other", none)).toBe("~/other");
		expect(workspaceSwitch(null, "~/other", none)).toBeNull();
		expect(workspaceSwitch("~/app", "~/app", none)).toBeNull();
	});
});

describe("workspaceSession", () => {
	const running = (instanceId: string, cwd: string, startedAt: number) => ({ instanceId, cwd, startedAt }) as RosterHost;
	const hosts = [running("old", "~/app", 1), running("new", "~/app", 3), running("other", "~/other", 5)];

	test("opens the workspace's most recently started running session", () => {
		expect(workspaceSession("~/app", hosts, "~/other")).toEqual({ kind: "live", instanceId: "new", agentId: null });
		expect(workspaceSession("~/app", hosts, undefined)).toEqual({ kind: "live", instanceId: "new", agentId: null });
	});

	test("opens nothing for All workspaces, a pane already in the workspace, or a workspace with no running session", () => {
		expect(workspaceSession(null, hosts, "~/other")).toBeNull();
		expect(workspaceSession("~/app", hosts, "~/app")).toBeNull();
		expect(workspaceSession("~/idle", hosts, "~/other")).toBeNull();
	});
});

describe("latestSession", () => {
	const running = (sessionId: string, cwd: string, startedAt: number) => ({ ...host(sessionId, cwd), startedAt }) as RosterHost;
	const saved = (sessionId: string, cwd: string, modifiedAt: number) => ({ ...past(sessionId, cwd, false), modifiedAt }) as PastSession;
	const latestIn = (hosts: RosterHost[], sessions: PastSession[]) => latestSession(sidebarSessions(hosts, sessions, "~/app", none));
	const sessions = [saved("older", "~/app", 10), saved("newer", "~/app", 30), saved("elsewhere", "~/other", 50)];

	test("opens the workspace's live session started last, even when a past one or another workspace's session is newer", () => {
		const hosts = [running("first", "~/app", 1), running("last", "~/app", 3), running("other", "~/other", 9)];
		expect(latestIn(hosts, sessions)).toEqual({ kind: "live", instanceId: "i-last", agentId: null });
	});

	test("opens the workspace's past session saved last when none is live there, and nothing when it has no session", () => {
		expect(latestIn([running("other", "~/other", 9)], sessions)).toEqual({ kind: "past", sessionId: "newer" });
		expect(latestIn([], [saved("elsewhere", "~/other", 50)])).toBeNull();
	});
});

describe("defaultCwd", () => {
	const host = (instanceId: string, cwdDisplay: string, startedAt: number) => ({ instanceId, cwd: cwdDisplay, cwdDisplay, startedAt }) as RosterHost;
	const past = (sessionId: string, cwdDisplay: string) => ({ sessionId, cwd: cwdDisplay, cwdDisplay }) as PastSession;
	const hosts = [host("a", "~/old", 1), host("b", "~/new", 2)];
	const sessions = [past("s1", ""), past("s2", "~/saved")];
	const all = { workspace: null };

	test("prefers the open session, then the newest live one, then the newest past one with a directory", () => {
		expect(defaultCwd({ kind: "live", instanceId: "a", agentId: null }, hosts, sessions, all)).toBe("~/old");
		expect(defaultCwd({ kind: "past", sessionId: "s2" }, hosts, sessions, all)).toBe("~/saved");
		expect(defaultCwd(null, hosts, sessions, all)).toBe("~/new");
		expect(defaultCwd({ kind: "past", sessionId: "s1" }, [], sessions, all)).toBe("~/saved");
		expect(defaultCwd(null, [], [], all)).toBe("~");
	});

	test("stays in the selected workspace, so the new session is listed under it", () => {
		expect(defaultCwd({ kind: "live", instanceId: "b", agentId: null }, hosts, sessions, { workspace: "~/old" })).toBe("~/old");
		expect(defaultCwd(null, hosts, sessions, { workspace: "~/saved" })).toBe("~/saved");
	});
});

describe("sidebarSessions", () => {
	const hosts = [host("h1", "~/a"), host("h2", "~/a"), host("h3", "~/b")];
	const sessions = [past("p1", "~/a", false), past("p2", "~/a", true), past("p3", "~/a", false), past("p4", "~/b", true)];

	test("a pinned session leaves its own list, and pinned past sessions list interrupted ones first", () => {
		const lists = sidebarSessions(hosts, sessions, null, new Set(["h2", "p1", "p4"]));
		expect(ids(lists.pinned.hosts)).toEqual(["h2"]);
		expect(ids(lists.pinned.past)).toEqual(["p4", "p1"]);
		expect(ids(lists.running)).toEqual(["h1", "h3"]);
		expect(ids(lists.interrupted)).toEqual(["p2"]);
		expect(ids(lists.ended)).toEqual(["p3"]);
	});

	test("a pinned session from another workspace stays out of the selected workspace's lists", () => {
		const lists = sidebarSessions(hosts, sessions, "~/a", new Set(["h3", "p4", "p3"]));
		expect(ids(lists.pinned.hosts)).toEqual([]);
		expect(ids(lists.pinned.past)).toEqual(["p3"]);
		expect(ids(lists.running)).toEqual(["h1", "h2"]);
	});

	test("an idle session leaves running for its own list, a pinned one stays pinned, and a question keeps it running", () => {
		const statuses = { h1: "idle", h2: "needs-input", h3: "working", h4: "idle", h5: "unknown" } as const;
		const live = Object.entries(statuses).map(([id, status]) => ({ ...host(id, "~/a"), status }));
		const lists = sidebarSessions(live, [], null, new Set(["h4"]));
		expect(ids(lists.pinned.hosts)).toEqual(["h4"]);
		expect(ids(lists.running)).toEqual(["h2", "h3", "h5"]);
		expect(ids(lists.idle)).toEqual(["h1"]);
	});

	test("a session whose subagents still run while its main agent's turn ended or only waits on them, or whose ended turn waits on a scheduled check, lists as waiting on work", () => {
		const live = (sessionId: string, status: HostStatus, turnWaits: boolean, agents: AgentRow[], scheduledCheck: ScheduledCheck | null = null) =>
			fromPartial<RosterHost>({ ...host(sessionId, "~/a"), status, turnWaits, agents, scheduledCheck });
		const lists = sidebarSessions(
			[
				live("idle-delegating", "idle", false, subagents("running")),
				live("waits-on-subagent", "working", true, subagents("idle", "running")),
				live("waits-on-check", "idle", false, [], { kind: "send", at: 5_000 }),
				live("waits-on-pull-request", "idle", false, [], { kind: "pull-request", prs: [{ pr: { owner: "o", repo: "r", number: 1 }, checks: "pending" }] }),
				live("works-before-check", "working", false, [], { kind: "send", at: 5_000 }),
				live("waits-on-bash-job", "working", true, []),
				live("works-beside-subagent", "working", false, subagents("running")),
				live("done", "idle", false, subagents("idle", "aborted")),
				live("asks", "needs-input", true, subagents("running")),
				live("pinned", "idle", false, subagents("running")),
			],
			[],
			null,
			new Set(["pinned"]),
		);
		expect(ids(lists.awaitingWork)).toEqual(["idle-delegating", "waits-on-subagent", "waits-on-check", "waits-on-pull-request"]);
		expect(ids(lists.running)).toEqual(["works-before-check", "waits-on-bash-job", "works-beside-subagent", "asks"]);
		expect(ids(lists.idle)).toEqual(["done"]);
		expect(ids(lists.pinned.hosts)).toEqual(["pinned"]);
	});

	test("a session waiting on CI lists after the other sessions waiting on work, and leaves for idle once every pull request it watches passes", () => {
		const watching = (sessionId: string, ...checks: (CheckState | null)[]) =>
			fromPartial<RosterHost>({ ...host(sessionId, "~/a"), status: "idle", scheduledCheck: { kind: "pull-request", prs: checks.map((state, number) => ({ pr: { owner: "o", repo: "r", number }, checks: state })) } });
		const lists = sidebarSessions(
			[
				watching("one-running", "passing", "pending"),
				watching("not-listed-yet", null),
				watching("one-failing", "passing", "failing"),
				fromPartial<RosterHost>({ ...host("waits-on-check", "~/a"), status: "idle", scheduledCheck: { kind: "send", at: 5_000 } }),
				watching("all-passed", "passing", "none"),
			],
			[],
			null,
			new Set(),
		);
		expect(ids(lists.awaitingWork)).toEqual(["waits-on-check", "one-running", "not-listed-yet", "one-failing"]);
		expect(ids(lists.idle)).toEqual(["all-passed"]);
	});

	test("the waiting count takes unread turns and open questions in the selected workspace, pinned ones included, and not a turn already read or one whose session waits on its subagents or a scheduled check", () => {
		const turn = fromPartial<UnreadTurn>({ at: 1, reply: "Done." });
		const rows = { h1: ["idle", turn], h2: ["needs-input", null], h3: ["working", null], h4: ["idle", turn], h5: ["unknown", null], h7: ["idle", null] } as const;
		const live = [
			...Object.entries(rows).map(([id, [status, unread]]) => ({ ...host(id, "~/a"), status, unread, requests: [] })),
			{ ...host("h6", "~/b"), status: "idle" as const, unread: turn, requests: [] },
			{ ...host("h8", "~/a"), status: "idle" as const, unread: turn, requests: [], agents: subagents("running") },
			{ ...host("h9", "~/a"), status: "idle" as const, unread: turn, requests: [], scheduledCheck: { kind: "send" as const, at: 5_000 } },
		];
		expect(waitingCount(sidebarSessions(live, [], "~/a", new Set(["h4"])))).toBe(3);
	});

	test("a workspace's rows go by start time, newest first, so a session's status change moves no row", () => {
		const started = (sessionId: string, startedAt: number, status: HostStatus) => fromPartial<RosterHost>({ ...host(sessionId, "~/a"), startedAt, status });
		const rows = (statuses: [HostStatus, HostStatus, HostStatus]) => ids(workspaceGroups(sidebarSessions([started("old", 1, statuses[0]), started("mid", 2, statuses[1]), started("new", 3, statuses[2])], [], null, none), [])[0]!.hosts);
		expect(rows(["idle", "working", "idle"])).toEqual(["new", "mid", "old"]);
		expect(rows(["working", "idle", "working"])).toEqual(["new", "mid", "old"]);
	});

	test("the previous and next session keys walk pinned rows first, then each workspace's rows, then Past with its interrupted rows", () => {
		const delegating = fromPartial<RosterHost>({ ...host("h9", "~/a"), status: "idle", agents: subagents("running") });
		const live = [delegating, { ...host("h0", "~/a"), status: "idle" as const }, ...hosts];
		const lists = sidebarSessions(live, sessions, "~/a", new Set(["h2", "p3"]));
		expect(listedViews(lists, [], workspaceGroups(lists, []))).toEqual([
			{ kind: "live", instanceId: "i-h2", agentId: null },
			{ kind: "past", sessionId: "p3" },
			{ kind: "live", instanceId: "i-h0", agentId: null },
			{ kind: "live", instanceId: "i-h1", agentId: null },
			{ kind: "live", instanceId: "i-h9", agentId: null },
			{ kind: "past", sessionId: "p2" },
			{ kind: "past", sessionId: "p1" },
		]);
	});

	test("the roster groups live sessions by workspace, busy workspaces first, each in the workspaces' order, and leaves interrupted ones to Past", () => {
		const workspace = (cwd: string) => ({ cwd, cwdDisplay: cwd });
		const live = [{ ...host("h1", "~/b"), status: "idle" as const }, { ...host("h2", "~/c"), status: "working" as const }];
		const lists = sidebarSessions(live, [past("p1", "~/a", true), past("p2", "~/a", false)], null, none);
		const groups = workspaceGroups(lists, [workspace("~/a"), workspace("~/quiet"), workspace("~/b")]);
		expect(groups.map(group => group.workspace.cwd)).toEqual(["~/b", "~/c", "~/a", "~/quiet"]);
		expect(groups.map(group => ids(group.hosts))).toEqual([["h1"], ["h2"], [], []]);
		expect(listedViews(lists, [], groups)).toEqual([
			{ kind: "live", instanceId: "i-h1", agentId: null },
			{ kind: "live", instanceId: "i-h2", agentId: null },
			{ kind: "past", sessionId: "p2" },
			{ kind: "past", sessionId: "p1" },
		]);
	});

	test("a discarded session stays in its workspace's folder under its live ones, out of Past, and walks there", () => {
		const workspace = (cwd: string) => ({ cwd, cwdDisplay: cwd });
		const discarded = { sessionId: "d1", cwd: "~/a", cwdDisplay: "~/a", interrupted: false, ended: "discard" } as PastSession;
		const lists = sidebarSessions([{ ...host("h1", "~/a"), status: "idle" as const }], [discarded, past("p1", "~/a", false)], null, none);
		expect(ids(lists.discarded)).toEqual(["d1"]);
		expect(ids(lists.ended)).toEqual(["p1"]);
		const groups = workspaceGroups(lists, [workspace("~/a"), workspace("~/b")]);
		expect(groups.map(group => [group.workspace.cwd, ids(group.hosts), ids(group.past)])).toEqual([
			["~/a", ["h1"], ["d1"]],
			["~/b", [], []],
		]);
		expect(listedViews(lists, [], groups)).toEqual([
			{ kind: "live", instanceId: "i-h1", agentId: null },
			{ kind: "past", sessionId: "d1" },
			{ kind: "past", sessionId: "p1" },
		]);
	});

	test("a session in a project leaves Pinned and its workspace's folder for its project's, across workspaces, and its rows walk first", () => {
		const workspace = (cwd: string) => ({ cwd, cwdDisplay: cwd });
		const live = [{ ...host("h1", "~/a"), status: "idle" as const }, { ...host("h2", "~/b"), status: "working" as const }, { ...host("h3", "~/a"), status: "idle" as const }];
		const lists = sidebarSessions(live, [past("p1", "~/a", true), past("p2", "~/b", false)], null, new Set(["h3"]));
		const project = fromPartial<Project>({ id: "x", name: "Launch", sessionIds: ["h2", "p1", "p2", "h3"] });
		const { groups: projects, rest } = projectGroups(lists, [project]);
		expect(projects.map(group => [ids(group.hosts), ids(group.past)])).toEqual([[["h3", "h2"], ["p1"]]]);
		expect(ids(rest.pinned.hosts)).toEqual([]);
		expect(ids(rest.ended)).toEqual(["p2"]);
		const groups = workspaceGroups(rest, [workspace("~/a"), workspace("~/b")]);
		expect(groups.map(group => [group.workspace.cwd, ids(group.hosts)])).toEqual([["~/a", ["h1"]], ["~/b", []]]);
		expect(listedViews(rest, projects, groups).slice(0, 3)).toEqual([
			{ kind: "live", instanceId: "i-h3", agentId: null },
			{ kind: "live", instanceId: "i-h2", agentId: null },
			{ kind: "past", sessionId: "p1" },
		]);
		expect(projectGroups(lists, []).rest).toBe(lists);
	});

	test("a project's Pilot walks first among its rows, even once the dashboard stopped its idle session", () => {
		const live = [{ ...host("h1", "~/a"), status: "idle" as const }];
		const lists = sidebarSessions(live, [{ ...past("p1", "~/a", false), ended: "idle" as const }], null, none);
		const project = fromPartial<Project>({ id: "x", name: "Launch", sessionIds: ["h1", "p1"], pilot: { sessionId: "p1", paused: false, maxSessions: 4 } });
		const { groups: projects, rest } = projectGroups(lists, [project]);
		expect(listedViews(rest, projects, []).slice(0, 2)).toEqual([
			{ kind: "past", sessionId: "p1" },
			{ kind: "live", instanceId: "i-h1", agentId: null },
		]);
	});

	test("the roster's workspace order stays put while a session's turn ends, though the idle sessions list first", () => {
		const workspaces = [{ cwd: "~/a", cwdDisplay: "~/a" }, { cwd: "~/b", cwdDisplay: "~/b" }];
		const order = (live: RosterHost[]) => workspaceGroups(sidebarSessions(live, [], null, none), workspaces).map(group => group.workspace.cwd);
		const working = [{ ...host("h1", "~/a"), status: "working" as const }, { ...host("h2", "~/b"), status: "working" as const }];
		expect(order(working)).toEqual(["~/a", "~/b"]);
		expect(order([working[0]!, { ...working[1]!, status: "idle" as const }])).toEqual(["~/a", "~/b"]);
		expect(order([{ ...working[0]!, status: "idle" as const }, working[1]!])).toEqual(["~/a", "~/b"]);
	});

	test("a search keeps the rows whose title or directory holds every word, in any order and any case, pinned ones included", () => {
		const titled = (row: RosterHost | PastSession, title: string | null, cwdDisplay: string) => ({ ...row, cwdDisplay, sessionName: title, title });
		const live = [titled(host("h1", "~/a"), "Fix login", "~/code/webapp"), titled(host("h2", "~/a"), "Fix billing", "~/code/api"), titled(host("h3", "~/b"), null, "~/code/webapp")] as RosterHost[];
		const saved = [titled(past("p1", "~/a", false), "Login copy", "~/code/webapp"), titled(past("p2", "~/a", false), "Login copy", "~/code/api")] as PastSession[];
		const lists = searchSessions(sidebarSessions(live, saved, null, new Set(["h2", "p1"])), "  WEBAPP login ", none);
		expect(ids(lists.running)).toEqual(["h1"]);
		expect(ids(lists.pinned.past)).toEqual(["p1"]);
		expect(ids([...lists.pinned.hosts, ...lists.ended])).toEqual([]);
		expect(ids(searchSessions(sidebarSessions(live, saved, "~/b", new Set()), "webapp", none).running)).toEqual(["h3"]);
	});

	test("a search also keeps the sessions whose conversation holds the words, though their title does not", () => {
		const saved = [{ ...past("p1", "~/a", false), title: "Fix billing" }, { ...past("p2", "~/a", false), title: "Fix login" }];
		const lists = searchSessions(sidebarSessions([], saved, null, none), "stripe webhook", new Set(["p1"]));
		expect(ids(lists.ended)).toEqual(["p1"]);
	});
});

describe("a session in a linked worktree", () => {
	const app = { cwd: "/code/app", cwdDisplay: "~/code/app" };
	const inWorktree = fromPartial<RosterHost>({ instanceId: "i-w", sessionId: "w", cwd: "/code/app-fix", cwdDisplay: "~/code/app-fix", workspace: app, startedAt: 2, agents: [] });
	const inMain = fromPartial<RosterHost>({ instanceId: "i-m", sessionId: "m", cwd: "/code/app", cwdDisplay: "~/code/app", workspace: null, startedAt: 1, agents: [] });

	test("counts in its repository's workspace, which lists it, while its directory is no workspace", () => {
		expect(listWorkspaces([inWorktree], [], [], [])).toEqual([app]);
		expect(ids(sidebarSessions([inWorktree, inMain], [], "/code/app", new Set()).running)).toEqual(["w", "m"]);
		expect(defaultCwd({ kind: "live", instanceId: "i-w", agentId: null }, [inWorktree], [], { workspace: "/code/app" })).toBe("~/code/app");
	});

	test("lists the workspaces put in order first, in that order, and the others after as sessions give them", () => {
		const [a, b, c] = ["a", "b", "c"].map(name => ({ cwd: `/code/${name}`, cwdDisplay: `~/code/${name}` }));
		expect(listWorkspaces([], [], [a!, b!, c!], ["/code/c", "/code/gone", "/code/a"])).toEqual([c, a, b]);
	});

	test("leaves the lists with its hidden workspace", () => {
		expect(ids(discoverableSessions([inWorktree, inMain], [], new Set(["/code/app"])).hosts)).toEqual([]);
	});
});

describe("rowPlacement", () => {
	const live = (instanceId: string, agentId: string | null = null): View => ({ kind: "live", instanceId, agentId });
	const saved: View = { kind: "past", sessionId: "s" };

	test("a session shown alone is alone, and one off screen is hidden", () => {
		expect(rowPlacement([live("a")], live("a"))).toBe("alone");
		expect(rowPlacement([live("a")], live("b"))).toBe("hidden");
		expect(rowPlacement([saved], saved)).toBe("alone");
		expect(rowPlacement([], saved)).toBe("hidden");
	});

	test("a session sharing the screen with another pane is in a split", () => {
		expect(rowPlacement([live("a"), saved], live("a"))).toBe("split");
		expect(rowPlacement([live("a"), saved], saved)).toBe("split");
		expect(rowPlacement([live("a"), saved], live("b"))).toBe("hidden");
	});

	test("a pane of one of its subagents shows the session", () => {
		expect(rowPlacement([live("a", "explore")], live("a"))).toBe("alone");
		expect(rowPlacement([live("a"), live("a", "explore")], live("a"))).toBe("split");
		expect(rowPlacement([live("b"), live("a", "explore")], live("a"))).toBe("split");
	});

	test("a past session with the same id as a live instance is not confused with it", () => {
		expect(rowPlacement([live("s")], saved)).toBe("hidden");
	});
});

describe("rosterFolders", () => {
	const workspace = (cwd: string) => ({ cwd, cwdDisplay: cwd });
	const groups = workspaceGroups(sidebarSessions([host("h1", "~/c")], [], null, none), ["~/a", "~/b", "~/c", "~/d"].map(workspace));
	const cwds = ({ shown }: { shown: { group: { workspace: { cwd: string } } }[] }) => shown.map(({ group }) => group.workspace.cwd);
	const options = { limit: 2, all: false, filtering: false };

	test("busy folders come first and the rest stay behind the limit", () => {
		const folders = rosterFolders(groups, options);
		expect(cwds(folders)).toEqual(["~/c", "~/a"]);
		expect(folders.more).toBe(2);
	});

	test("the full list folds back only when more folders match than the limit", () => {
		expect(rosterFolders(groups, { ...options, all: true }).foldable).toBe(true);
		expect(rosterFolders(groups, { ...options, all: true, limit: 4 }).foldable).toBe(false);
		expect(rosterFolders(groups, { ...options, all: true, filtering: true }).foldable).toBe(false);
	});
});

test("the paired machines' sessions list in one group per machine, newest first", () => {
	const studio = { id: "studio", name: "Studio Mac", lastSeenAt: null };
	const older = fromPartial<RosterHost>({ ...host("old", "/work"), instanceId: "studio~old", startedAt: 1, machine: studio });
	const newer = fromPartial<RosterHost>({ ...host("new", "/work"), instanceId: "studio~new", startedAt: 2, machine: studio });
	expect(machineGroups([older, newer], [])).toEqual([{ machine: studio, hosts: [newer, older], needsUpdate: false }]);
});

test("a paired machine without sessions lists while online or on another build, so its projects show, and not while offline", () => {
	const views = [
		fromPartial<MachineView>({ id: "windows", name: "Windows", state: { kind: "needs-update" } }),
		fromPartial<MachineView>({ id: "studio", name: "Studio", state: { kind: "online" } }),
		fromPartial<MachineView>({ id: "attic", name: "Attic", state: { kind: "offline", lastSeenAt: null } }),
	];
	expect(machineGroups([], views)).toEqual([
		{ machine: { id: "windows", name: "Windows", lastSeenAt: null }, hosts: [], needsUpdate: true },
		{ machine: { id: "studio", name: "Studio", lastSeenAt: null }, hosts: [], needsUpdate: false },
	]);
});

test("a paired machine's sessions sit under its open projects, the rest apart; an archived project does not list", () => {
	const inPlan = fromPartial<RosterHost>({ ...host("a", "/work"), sessionId: "s-a" });
	const loose = fromPartial<RosterHost>({ ...host("b", "/work"), sessionId: "s-b" });
	const plan = fromPartial<Project>({ id: "plan", sessionIds: ["s-a"] });
	const old = fromPartial<Project>({ id: "old", sessionIds: ["s-b"], archivedAt: "2026-12-01T00:00:00Z" });
	expect(machineProjects([inPlan, loose], [plan, old])).toEqual({ projects: [{ project: plan, hosts: [inPlan] }], rest: [loose] });
});
