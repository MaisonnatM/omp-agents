import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, test } from "bun:test";
import type { CheckState } from "../src/shared/github";
import type { AgentRow, AgentStatus, HostStatus, PastSession, RosterHost, ScheduledCheck, UnreadTurn, View } from "../src/shared/sessions";
import type { MachineView } from "../src/shared/machines";
import { defaultCwd, discoverableSessions, latestSession, listedViews, listWorkspaces, machineGroups, remoteInWorkspace, type RosterSections, rosterSections, rowPlacement, searchSessions, sidebarSessions, waitingCount, workspaceSession, workspaceSwitch } from "./sessions";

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

	test("hidden sessions stay out of the lists without losing saved rows", () => {
		const hosts = [host("hidden-live", "/tmp/job"), host("running", "~/workspace")];
		const sessions = [
			past("hidden-interrupted", "/private/tmp/job", true),
			past("hidden-ended", "/tmp/", false),
			past("interrupted", "~/workspace", true),
			past("ended", "~/workspace", false),
		];
		const visible = discoverableSessions(hosts, sessions, none);
		const lists = sidebarSessions(visible.hosts, visible.past, null);
		expect(ids(lists.running)).toEqual(["running"]);
		expect(ids(lists.interrupted)).toEqual(["interrupted"]);
		expect(ids(lists.ended)).toEqual(["ended"]);
		expect(ids(hosts)).toEqual(["hidden-live", "running"]);
		expect(ids(sessions)).toEqual(["hidden-interrupted", "hidden-ended", "interrupted", "ended"]);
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
	const latestIn = (hosts: RosterHost[], sessions: PastSession[]) => latestSession(sidebarSessions(hosts, sessions, "~/app"));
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

	test("a session from another workspace stays out of the selected workspace's lists", () => {
		const lists = sidebarSessions(hosts, sessions, "~/a");
		expect(ids(lists.running)).toEqual(["h1", "h2"]);
		expect(ids(lists.interrupted)).toEqual(["p2"]);
		expect(ids(lists.ended)).toEqual(["p1", "p3"]);
	});

	test("an idle session leaves running for its own list, and a question keeps it running", () => {
		const statuses = { h1: "idle", h2: "needs-input", h3: "working", h5: "unknown" } as const;
		const live = Object.entries(statuses).map(([id, status]) => ({ ...host(id, "~/a"), status }));
		const lists = sidebarSessions(live, [], null);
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
			],
			[],
			null,
		);
		expect(ids(lists.awaitingWork)).toEqual(["idle-delegating", "waits-on-subagent", "waits-on-check", "waits-on-pull-request"]);
		expect(ids(lists.running)).toEqual(["works-before-check", "waits-on-bash-job", "works-beside-subagent", "asks"]);
		expect(ids(lists.idle)).toEqual(["done"]);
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
		);
		expect(ids(lists.awaitingWork)).toEqual(["waits-on-check", "one-running", "not-listed-yet", "one-failing"]);
		expect(ids(lists.idle)).toEqual(["all-passed"]);
	});

	test("the waiting count takes unread turns and open questions in the selected workspace, and not a turn already read or one whose session waits on its subagents or a scheduled check", () => {
		const turn = fromPartial<UnreadTurn>({ at: 1, reply: "Done." });
		const rows = { h1: ["idle", turn], h2: ["needs-input", null], h3: ["working", null], h4: ["idle", turn], h5: ["unknown", null], h7: ["idle", null] } as const;
		const live = [
			...Object.entries(rows).map(([id, [status, unread]]) => ({ ...host(id, "~/a"), status, unread, requests: [] })),
			{ ...host("h6", "~/b"), status: "idle" as const, unread: turn, requests: [] },
			{ ...host("h8", "~/a"), status: "idle" as const, unread: turn, requests: [], agents: subagents("running") },
			{ ...host("h9", "~/a"), status: "idle" as const, unread: turn, requests: [], scheduledCheck: { kind: "send" as const, at: 5_000 } },
		];
		expect(waitingCount(sidebarSessions(live, [], "~/a"))).toBe(3);
	});

	test("a search keeps the rows whose title or directory holds every word, in any order and any case", () => {
		const titled = (row: RosterHost | PastSession, title: string | null, cwdDisplay: string) => ({ ...row, cwdDisplay, sessionName: title, title });
		const live = [titled(host("h1", "~/a"), "Fix login", "~/code/webapp"), titled(host("h2", "~/a"), "Fix billing", "~/code/api"), titled(host("h3", "~/b"), null, "~/code/webapp")] as RosterHost[];
		const saved = [titled(past("p1", "~/a", false), "Login copy", "~/code/webapp"), titled(past("p2", "~/a", false), "Login copy", "~/code/api")] as PastSession[];
		const lists = searchSessions(sidebarSessions(live, saved, null), "  WEBAPP login ", none);
		expect(ids(lists.running)).toEqual(["h1"]);
		expect(ids(lists.ended)).toEqual(["p1"]);
		expect(ids(searchSessions(sidebarSessions(live, saved, "~/b"), "webapp", none).running)).toEqual(["h3"]);
	});

	test("a search also keeps the sessions whose conversation holds the words, though their title does not", () => {
		const saved = [{ ...past("p1", "~/a", false), title: "Fix billing" }, { ...past("p2", "~/a", false), title: "Fix login" }];
		const lists = searchSessions(sidebarSessions([], saved, null), "stripe webhook", new Set(["p1"]));
		expect(ids(lists.ended)).toEqual(["p1"]);
	});
});

describe("a session in a linked worktree", () => {
	const app = { cwd: "/code/app", cwdDisplay: "~/code/app" };
	const inWorktree = fromPartial<RosterHost>({ instanceId: "i-w", sessionId: "w", cwd: "/code/app-fix", cwdDisplay: "~/code/app-fix", workspace: app, startedAt: 2, agents: [] });
	const inMain = fromPartial<RosterHost>({ instanceId: "i-m", sessionId: "m", cwd: "/code/app", cwdDisplay: "~/code/app", workspace: null, startedAt: 1, agents: [] });

	test("counts in its repository's workspace, which lists it, while its directory is no workspace", () => {
		expect(listWorkspaces([inWorktree], [], [], [])).toEqual([app]);
		expect(ids(sidebarSessions([inWorktree, inMain], [], "/code/app").running)).toEqual(["w", "m"]);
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

describe("rosterSections", () => {
	const turn = fromPartial<UnreadTurn>({ at: 1, reply: "Done." });
	const live = (sessionId: string, startedAt: number, over: Parameters<typeof fromPartial<RosterHost>>[0] = {}) =>
		fromPartial<RosterHost>({ ...host(sessionId, "~/a"), startedAt, status: "idle", requests: [], unread: null, ...over });
	const saved = (sessionId: string, modifiedAt: number, over: Partial<PastSession> = {}) => ({ ...past(sessionId, "~/a", false), modifiedAt, ...over }) as PastSession;
	const sectionIds = (sections: RosterSections) => Object.fromEntries(Object.entries(sections).map(([name, rows]) => [name, ids(rows)]));

	test("each live session lists once by what it needs, newest started first, and the keys walk that order down to Past", () => {
		const hosts = [
			live("read", 1),
			live("unread", 2, { unread: turn }),
			live("asks", 3, { status: "needs-input" }),
			live("works", 4, { status: "working" }),
			live("delegates", 5, { unread: turn, agents: subagents("running") }),
			live("scheduled", 6, { unread: turn, scheduledCheck: { kind: "send", at: 5_000 } }),
			live("silent", 7, { status: "unknown" }),
		];
		const sessions = [saved("ended", 1), saved("interrupted", 2, { interrupted: true }), saved("discarded", 3, { ended: "discard" })];
		const sections = rosterSections(sidebarSessions(hosts, sessions, null), [], none, none);
		expect(sectionIds(sections)).toEqual({
			needsYou: ["asks", "unread"],
			working: ["scheduled", "delegates", "works"],
			settled: ["silent", "read"],
			discarded: ["discarded"],
			repairs: [],
			repairsPast: [],
			routines: [],
			past: ["interrupted", "ended"],
		});
		expect(listedViews(sections).map(view => (view.kind === "live" ? view.instanceId : view.sessionId))).toEqual([
			"i-asks", "i-unread", "i-scheduled", "i-delegates", "i-works", "i-silent", "i-read", "discarded", "interrupted", "ended",
		]);
	});

	test("a routine's session shows once it stops or waits, and a repair's sits apart until it stops; past ones leave once reviewed", () => {
		const hosts = [live("r-works", 1, { status: "working" }), live("r-done", 2, { unread: turn }), live("r-waits", 3, { scheduledCheck: { kind: "send", at: 5_000 } }), live("x-works", 4, { status: "working" }), live("x-done", 5, { unread: turn })];
		const sessions = [saved("r-idle", 1, { ended: "idle" }), saved("r-merged", 2, { ended: "merge" }), saved("x-idle", 3, { ended: "idle" }), saved("x-self", 4, { ended: "self" })];
		const routines = new Set(["r-works", "r-done", "r-waits", "r-idle", "r-merged"]);
		const repairs = new Set(["x-works", "x-done", "x-idle", "x-self"]);
		expect(sectionIds(rosterSections(sidebarSessions(hosts, sessions, null), [], routines, repairs))).toEqual({
			needsYou: ["x-done", "r-done"],
			working: ["r-waits"],
			settled: [],
			discarded: [],
			repairs: ["x-works"],
			repairsPast: ["x-idle"],
			routines: ["r-idle"],
			past: [],
		});
	});

	test("a paired machine's session sorts with this computer's, and a picked workspace keeps the ones in a workspace of that name", () => {
		const remote = live("remote", 2, { cwd: "/Users/b/code/app", cwdDisplay: "~/code/app", workspace: null });
		const other = live("other", 3, { cwd: "/Users/b/code/site", cwdDisplay: "~/code/site", workspace: null });
		const sections = rosterSections(sidebarSessions([live("here", 1)], [], null), [remote, other], none, none);
		expect(ids(sections.settled)).toEqual(["other", "remote", "here"]);
		expect(ids(remoteInWorkspace([remote, other], { cwd: "/Users/a/work/app", cwdDisplay: "~/work/app" }))).toEqual(["remote"]);
		expect(ids(remoteInWorkspace([remote, other], null))).toEqual(["remote", "other"]);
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

