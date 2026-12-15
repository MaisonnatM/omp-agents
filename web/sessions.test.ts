import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, test } from "bun:test";
import type { CheckState } from "../src/shared/github";
import type { AgentRow, AgentStatus, HostStatus, PastSession, RosterHost, ScheduledCheck, UnreadTurn, View } from "../src/shared/sessions";
import type { Project } from "../src/shared/projects";
import type { MachineView } from "../src/shared/machines";
import { dateSections, defaultCwd, discoverableSessions, latestSession, listedViews, listWorkspaces, machineGroups, projectGroups, rowPlacement, searchSessions, sidebarSessions, liveRows, waitingCount, workspaceSession, workspaceSwitch } from "./sessions";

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

	test("hidden sessions stay out of the pinned and saved lists without losing saved rows", () => {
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
		expect(ids(lists.past)).toEqual(["interrupted", "ended"]);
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
	const running = (instanceId: string, cwd: string, startedAt: number) => ({ instanceId, sessionId: instanceId, cwd, startedAt }) as RosterHost;
	const hosts = [running("old", "~/app", 1), running("new", "~/app", 3), running("other", "~/other", 5)];

	test("opens the workspace's most recently started running session", () => {
		expect(workspaceSession("~/app", hosts, "~/other")).toEqual({ sessionId: "new", agentId: null });
		expect(workspaceSession("~/app", hosts, undefined)).toEqual({ sessionId: "new", agentId: null });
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
		expect(latestIn(hosts, sessions)).toEqual({ sessionId: "last", agentId: null });
	});

	test("opens the workspace's past session saved last when none is live there, and nothing when it has no session", () => {
		expect(latestIn([running("other", "~/other", 9)], sessions)).toEqual({ sessionId: "newer", agentId: null });
		expect(latestIn([], [saved("elsewhere", "~/other", 50)])).toBeNull();
	});
});

describe("defaultCwd", () => {
	const host = (instanceId: string, cwdDisplay: string, startedAt: number) => ({ instanceId, sessionId: instanceId, cwd: cwdDisplay, cwdDisplay, startedAt }) as RosterHost;
	const past = (sessionId: string, cwdDisplay: string) => ({ sessionId, cwd: cwdDisplay, cwdDisplay }) as PastSession;
	const hosts = [host("a", "~/old", 1), host("b", "~/new", 2)];
	const sessions = [past("s1", ""), past("s2", "~/saved")];
	const all = { workspace: null };

	test("prefers the open session, then the newest live one, then the newest past one with a directory", () => {
		expect(defaultCwd({ sessionId: "a", agentId: null }, hosts, sessions, all)).toBe("~/old");
		expect(defaultCwd({ sessionId: "s2", agentId: null }, hosts, sessions, all)).toBe("~/saved");
		expect(defaultCwd(null, hosts, sessions, all)).toBe("~/new");
		expect(defaultCwd({ sessionId: "s1", agentId: null }, [], sessions, all)).toBe("~/saved");
		expect(defaultCwd(null, [], [], all)).toBe("~");
	});

	test("stays in the selected workspace, so the new session is listed under it", () => {
		expect(defaultCwd({ sessionId: "b", agentId: null }, hosts, sessions, { workspace: "~/old" })).toBe("~/old");
		expect(defaultCwd(null, hosts, sessions, { workspace: "~/saved" })).toBe("~/saved");
	});
});

describe("sidebarSessions", () => {
	const hosts = [host("h1", "~/a"), host("h2", "~/a"), host("h3", "~/b")];
	const sessions = [past("p1", "~/a", false), past("p2", "~/a", true), past("p3", "~/a", false), past("p4", "~/b", true)];

	test("a pinned session leaves its own list", () => {
		const lists = sidebarSessions(hosts, sessions, null, new Set(["h2", "p1", "p4"]));
		expect(ids(lists.pinned.hosts)).toEqual(["h2"]);
		expect(ids(lists.pinned.past)).toEqual(["p4", "p1"]);
		expect(ids(lists.running)).toEqual(["h1", "h3"]);
		expect(ids(lists.past)).toEqual(["p3", "p2"]);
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

	test("Recents' live rows go by start time, newest first, across workspaces, so a session's status change moves no row", () => {
		const started = (sessionId: string, startedAt: number, status: HostStatus, cwd: string) => fromPartial<RosterHost>({ ...host(sessionId, cwd), startedAt, status });
		const rows = (statuses: [HostStatus, HostStatus, HostStatus]) => ids(liveRows(sidebarSessions([started("old", 1, statuses[0], "~/a"), started("mid", 2, statuses[1], "~/b"), started("new", 3, statuses[2], "~/a")], [], null, none)));
		expect(rows(["idle", "working", "idle"])).toEqual(["new", "mid", "old"]);
		expect(rows(["working", "idle", "working"])).toEqual(["new", "mid", "old"]);
	});

	test("the previous and next session keys walk pinned rows first, then Recents, those omp runs before the others", () => {
		const delegating = fromPartial<RosterHost>({ ...host("h9", "~/a"), status: "idle", agents: subagents("running") });
		const live = [delegating, { ...host("h0", "~/a"), status: "idle" as const }, ...hosts];
		const lists = sidebarSessions(live, sessions, "~/a", new Set(["h2", "p3"]));
		expect(listedViews(lists, [], liveRows(lists))).toEqual([
			{ sessionId: "h2", agentId: null },
			{ sessionId: "p3", agentId: null },
			{ sessionId: "h0", agentId: null },
			{ sessionId: "h1", agentId: null },
			{ sessionId: "h9", agentId: null },
			{ sessionId: "p2", agentId: null },
			{ sessionId: "p1", agentId: null },
		]);
	});

	test("Recents lists every workspace's conversations in one list, those omp runs first, however its omp stopped", () => {
		const live = [{ ...host("h1", "~/b"), status: "idle" as const }, { ...host("h2", "~/c"), status: "working" as const }];
		const discarded = { sessionId: "d1", cwd: "~/a", cwdDisplay: "~/a", interrupted: false, ended: "discard" } as PastSession;
		const lists = sidebarSessions(live, [past("p1", "~/a", true), discarded, past("p2", "~/a", false)], null, none);
		expect(listedViews(lists, [], liveRows(lists))).toEqual([
			{ sessionId: "h1", agentId: null },
			{ sessionId: "h2", agentId: null },
			{ sessionId: "p2", agentId: null },
			{ sessionId: "p1", agentId: null },
			{ sessionId: "d1", agentId: null },
		]);
	});

	test("a session in a project leaves Pinned and Recents for its project's folder, across workspaces, and its rows walk first", () => {
		const live = [{ ...host("h1", "~/a"), status: "idle" as const }, { ...host("h2", "~/b"), status: "working" as const }, { ...host("h3", "~/a"), status: "idle" as const }];
		const lists = sidebarSessions(live, [past("p1", "~/a", true), past("p2", "~/b", false)], null, new Set(["h3"]));
		const project = fromPartial<Project>({ id: "x", name: "Launch", sessionIds: ["h2", "p1", "p2", "h3"] });
		const { groups: projects, rest } = projectGroups(lists, [project]);
		expect(projects.map(group => [ids(group.hosts), ids(group.past)])).toEqual([[["h3", "h2"], ["p2", "p1"]]]);
		expect(ids(rest.pinned.hosts)).toEqual([]);
		expect(ids(rest.past)).toEqual([]);
		expect(ids(liveRows(rest))).toEqual(["h1"]);
		expect(listedViews(rest, projects, liveRows(rest)).slice(0, 3)).toEqual([
			{ sessionId: "h3", agentId: null },
			{ sessionId: "h2", agentId: null },
			{ sessionId: "p2", agentId: null },
		]);
		expect(projectGroups(lists, []).rest).toBe(lists);
	});

	test("a project's Pilot walks first among its rows, even once the dashboard stopped its idle session", () => {
		const live = [{ ...host("h1", "~/a"), status: "idle" as const }];
		const lists = sidebarSessions(live, [{ ...past("p1", "~/a", false), ended: "idle" as const }], null, none);
		const project = fromPartial<Project>({ id: "x", name: "Launch", sessionIds: ["h1", "p1"], pilot: { sessionId: "p1", paused: false, maxSessions: 4 } });
		const { groups: projects, rest } = projectGroups(lists, [project]);
		expect(listedViews(rest, projects, []).slice(0, 2)).toEqual([
			{ sessionId: "p1", agentId: null },
			{ sessionId: "h1", agentId: null },
		]);
	});

	test("a search keeps the rows whose title or directory holds every word, in any order and any case, pinned ones included", () => {
		const titled = (row: RosterHost | PastSession, title: string | null, cwdDisplay: string) => ({ ...row, cwdDisplay, sessionName: title, title });
		const live = [titled(host("h1", "~/a"), "Fix login", "~/code/webapp"), titled(host("h2", "~/a"), "Fix billing", "~/code/api"), titled(host("h3", "~/b"), null, "~/code/webapp")] as RosterHost[];
		const saved = [titled(past("p1", "~/a", false), "Login copy", "~/code/webapp"), titled(past("p2", "~/a", false), "Login copy", "~/code/api")] as PastSession[];
		const lists = searchSessions(sidebarSessions(live, saved, null, new Set(["h2", "p1"])), "  WEBAPP login ", none);
		expect(ids(lists.running)).toEqual(["h1"]);
		expect(ids(lists.pinned.past)).toEqual(["p1"]);
		expect(ids([...lists.pinned.hosts, ...lists.past])).toEqual([]);
		expect(ids(searchSessions(sidebarSessions(live, saved, "~/b", new Set()), "webapp", none).running)).toEqual(["h3"]);
	});

	test("a search also keeps the sessions whose conversation holds the words, though their title does not", () => {
		const saved = [{ ...past("p1", "~/a", false), title: "Fix billing" }, { ...past("p2", "~/a", false), title: "Fix login" }];
		const lists = searchSessions(sidebarSessions([], saved, null, none), "stripe webhook", new Set(["p1"]));
		expect(ids(lists.past)).toEqual(["p1"]);
	});
});

describe("dateSections", () => {
	const now = new Date(2026, 11, 15, 10).getTime();
	const at = (month: number, day: number, hour = 12) => ({ ...past(`${month}-${day}-${hour}`, "~/a", false), modifiedAt: new Date(2026, month, day, hour).getTime() }) as PastSession;
	const sections = (rows: (RosterHost | PastSession)[]) => dateSections(rows, now).map(({ section, rows: dated }) => [section, ids(dated)]);

	test("heads each run of rows with how many calendar days ago it was last active", () => {
		const rows = [at(11, 15, 0), at(11, 14, 23), at(11, 14, 0), at(11, 8, 0), at(11, 7, 23), at(10, 1)];
		expect(sections(rows)).toEqual([
			["Today", ["11-15-0"]],
			["Yesterday", ["11-14-23", "11-14-0"]],
			["Previous 7 days", ["11-8-0"]],
			["Older", ["11-7-23", "10-1-12"]],
		]);
	});

	test("a conversation omp runs is active today, whenever it started", () => {
		expect(sections([{ ...host("h1", "~/a"), startedAt: 0 }, at(11, 15, 9), at(11, 1)])).toEqual([
			["Today", ["h1", "11-15-9"]],
			["Older", ["11-1-12"]],
		]);
	});
});

describe("a session in a linked worktree", () => {
	const app = { cwd: "/code/app", cwdDisplay: "~/code/app" };
	const inWorktree = fromPartial<RosterHost>({ instanceId: "i-w", sessionId: "w", cwd: "/code/app-fix", cwdDisplay: "~/code/app-fix", workspace: app, startedAt: 2, agents: [] });
	const inMain = fromPartial<RosterHost>({ instanceId: "i-m", sessionId: "m", cwd: "/code/app", cwdDisplay: "~/code/app", workspace: null, startedAt: 1, agents: [] });

	test("counts in its repository's workspace, which lists it, while its directory is no workspace", () => {
		expect(listWorkspaces([inWorktree], [], [], [])).toEqual([app]);
		expect(ids(sidebarSessions([inWorktree, inMain], [], "/code/app", new Set()).running)).toEqual(["w", "m"]);
		expect(defaultCwd({ sessionId: inWorktree.sessionId, agentId: null }, [inWorktree], [], { workspace: "/code/app" })).toBe("~/code/app");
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
	const live = (sessionId: string, agentId: string | null = null): View => ({ sessionId, agentId });

	test("a conversation shown alone is alone, and one off screen is hidden", () => {
		expect(rowPlacement([live("a")], "a")).toBe("alone");
		expect(rowPlacement([live("a")], "b")).toBe("hidden");
		expect(rowPlacement([], "a")).toBe("hidden");
	});

	test("a conversation sharing the screen with another pane is in a split", () => {
		expect(rowPlacement([live("a"), live("s")], "a")).toBe("split");
		expect(rowPlacement([live("a"), live("s")], "s")).toBe("split");
		expect(rowPlacement([live("a"), live("s")], "b")).toBe("hidden");
	});

	test("a pane of one of its subagents shows the conversation", () => {
		expect(rowPlacement([live("a", "explore")], "a")).toBe("alone");
		expect(rowPlacement([live("a"), live("a", "explore")], "a")).toBe("split");
		expect(rowPlacement([live("b"), live("a", "explore")], "a")).toBe("split");
	});
});

test("the paired machines' sessions list in one group per machine, newest first", () => {
	const studio = { id: "studio", name: "Studio Mac", lastSeenAt: null, os: null };
	const older = fromPartial<RosterHost>({ ...host("old", "/work"), instanceId: "studio~old", startedAt: 1, machine: studio });
	const newer = fromPartial<RosterHost>({ ...host("new", "/work"), instanceId: "studio~new", startedAt: 2, machine: studio });
	expect(machineGroups([older, newer], [])).toEqual([{ machine: studio, hosts: [newer, older], needsUpdate: false }]);
});

test("a paired machine on another build lists as an empty group that needs an update, and an online one without sessions does not list", () => {
	const views = [
		fromPartial<MachineView>({ id: "windows", name: "Windows", state: { kind: "needs-update" }, facts: fromPartial({ os: "windows" }) }),
		fromPartial<MachineView>({ id: "studio", name: "Studio", state: { kind: "online" }, facts: null }),
	];
	expect(machineGroups([], views)).toEqual([{ machine: { id: "windows", name: "Windows", lastSeenAt: null, os: "windows" }, hosts: [], needsUpdate: true }]);
});
