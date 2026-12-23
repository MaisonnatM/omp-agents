import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { fromPartial } from "@total-typescript/shoehorn";
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DashboardSession } from "../dashboard-session";
import * as commands from "../commands";
import * as git from "../git";
import type { TrustAsk } from "../shared/project-trust";
import { newSessionRequest, type SessionFacts } from "../shared/sessions";
import { TaskClaims } from "../task-claims";
import { claudeCodeRoot } from "../foreign/claude-code";
import { codexHome } from "../foreign/codex";
import { flushJsonFiles } from "../fs";
import * as keeperLink from "../keeper-link";
import { pidFileOf } from "../keeper-wire";
import * as rpc from "../omp/rpc";
import { runChecked } from "../proc";
import { refuseUntil } from "./http";
import { InterruptedSessions } from "./interrupted";
import { LiveSessions } from "./live-sessions";
import { PrivateSessions } from "./private-sessions";
import { UntrustedProjectError, untrustedText } from "./project-trust-file";
import { EndedWorktrees, endSession, restoreEndedWorktree } from "./session-end";
import { createStarter, reattachAll, type SessionJoin } from "./start";
import { displayPath } from "../paths";

afterEach(() => mock.restore());

test("a Claude Code or Codex session neither resumes nor forks, before any omp starts", async () => {
	const claudeFile = join(claudeCodeRoot(), "-work", "c1.jsonl");
	const codexFile = join(codexHome(), "sessions", "2026", "10", "01", "rollout-x1.jsonl");
	const start = createStarter({
		sessions: fromPartial<LiveSessions>({
			sessionIds: () => new Set<string>(),
			allocate: () => {
				throw new Error("no omp should start");
			},
		}),
		pathFor: () => codexFile,
		savedFile: () => claudeFile,
		factsFor: () => { throw new Error("A read-only resume must not inspect omp facts."); },
		onStarted: () => {},
		onRepair: () => {},
		onThread: () => {},
		workspaceOf: async cwd => cwd,
		joinProject: () => {},
		claimSteps: () => {},
		admit: async () => { throw new Error("A read-only start must not take a census."); },
		restoreWorktree: async () => { throw new Error("A read-only resume must not add a worktree back."); },
		joinFor: () => ({ rpc: rpc.PLAIN_LAUNCH, attach: () => {} }),
		privateSessions: fromPartial<PrivateSessions>({ holds: () => false }),
		watcherOf: () => null,
	});
	expect(await start({ kind: "resume", sessionId: "c1" })).toMatchObject({ ok: false, error: expect.stringContaining("read-only") });
	expect(await start({ kind: "fork", view: { kind: "past", sessionId: "x1" }, entryId: "e1" })).toMatchObject({ ok: false, error: expect.stringContaining("read-only") });
});

test("a private session does not fork, before any omp starts, since its copy would outlive it", async () => {
	const root = join(tmpdir(), "omp-agents-private-start");
	const start = createStarter({
		sessions: fromPartial<LiveSessions>({
			sessionIds: () => new Set<string>(),
			allocate: () => {
				throw new Error("no omp should start");
			},
		}),
		pathFor: () => join(root, "i1", "--work--", "2026-11-03T10-00-00-000Z_s1.jsonl"),
		savedFile: () => null,
		factsFor: () => ({ pullRequests: [], worktree: null, branch: null, ship: null, land: null, issues: [], arenas: [], workspace: null, gone: false }),
		onStarted: () => {},
		onRepair: () => {},
		onThread: () => {},
		workspaceOf: async cwd => cwd,
		joinProject: () => {},
		claimSteps: () => {},
		admit: async () => {},
		restoreWorktree: async () => {},
		joinFor: () => ({ rpc: rpc.PLAIN_LAUNCH, attach: () => {} }),
		privateSessions: new PrivateSessions({ root }),
		watcherOf: () => null,
	});
	const view = { kind: "live", instanceId: "i1", agentId: null } as const;
	expect(await start({ kind: "fork", view, entryId: "e1" })).toMatchObject({ ok: false, error: expect.stringContaining("private session") });
});

test("the server learns which sessions survived before it lists or hears any, and lists none that exited as it attached", async () => {
	spyOn(rpc, "keptSessions").mockReturnValue(["i-kept", "i-gone", "i-broken"]);
	spyOn(console, "error").mockImplementation(() => {});
	spyOn(DashboardSession, "reattach").mockImplementation(async (instanceId, _toolsFor, emit) => {
		if (instanceId === "i-broken") throw new Error("omp did not answer");
		// A question omp still waits on reaches the session while it attaches.
		emit({ kind: "roster" });
		const fields = { instanceId: { value: instanceId }, sessionId: { value: `s-${instanceId}` }, finished: { value: () => instanceId === "i-gone" } };
		return fromPartial(Object.create(DashboardSession.prototype, fields));
	});
	const dir = mkdtempSync(join(TMP, "ost-"));
	try {
		const heard: string[] = [];
		const sessions: LiveSessions = new LiveSessions((instanceId, update) => heard.push(`${update.kind} ${instanceId}, listed: ${sessions.get(instanceId) !== undefined}`), undefined, join(dir, "unread.json"));
		const joinFor = (): SessionJoin => ({ rpc: rpc.PLAIN_LAUNCH, attach: session => { heard.push(`attach ${session.instanceId}`); } });
		await reattachAll(sessions, joinFor, () => false, survived => {
			heard.push(`recover ${[...survived].join(" ")}`);
			return new Set();
		});
		expect(heard).toEqual(["recover s-i-kept", "attach i-kept", "roster i-kept, listed: true"]);
		expect([sessions.get("i-gone"), sessions.get("i-broken")]).toEqual([undefined, undefined]);
		// The cleanup after a merge ends only sessions this dashboard started, which a reattached one still is.
		expect(sessions.started("i-kept")?.sessionId).toBe("s-i-kept");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a reattached session whose turn ended while no server listened is listed with that turn unread, even one stopped before any reply, and a turn left unread before the restart comes back", async () => {
	const dir = mkdtempSync(join(TMP, "ost-"));
	try {
		const file = join(dir, "session.jsonl");
		const line = (timestamp: string, role: string, text: string) => `${JSON.stringify({ type: "message", timestamp, message: { role, content: [{ type: "text", text }] } })}\n`;
		writeFileSync(file, `${JSON.stringify({ type: "session", id: "s", cwd: dir })}\n${line("2026-11-02T10:00:00.000Z", "user", "Sleep 12 seconds")}${line("2026-11-02T10:00:12.000Z", "assistant", "done")}`);
		// Stopped while its prompt waited on the model, so the file ends on the prompt, as a turn the server hears end with no reply.
		const prompted = join(dir, "prompted.jsonl");
		writeFileSync(prompted, `${JSON.stringify({ type: "session", id: "s", cwd: dir })}\n${line("2026-11-02T10:00:20.000Z", "user", "Run the tests")}`);
		const unreadPath = join(dir, "unread.json");
		new LiveSessions(() => {}, undefined, unreadPath).markUnread("i-saved", { at: 5_000, reply: "Saved reply." });
		flushJsonFiles();

		spyOn(rpc, "keptSessions").mockReturnValue(["i-ended", "i-prompted", "i-working", "i-idle", "i-saved"]);
		spyOn(DashboardSession, "reattach").mockImplementation(async instanceId => {
			const fields = {
				instanceId: { value: instanceId },
				sessionId: { value: `s-${instanceId}` },
				sessionFile: { value: instanceId === "i-prompted" ? prompted : file },
				cwd: { value: dir },
				status: { value: instanceId === "i-working" ? "working" : "idle" },
				finished: { value: () => false },
				row: { value: () => ({ instanceId }) },
			};
			return fromPartial(Object.create(DashboardSession.prototype, fields));
		});
		const sessions = new LiveSessions(() => {}, new TaskClaims(join(dir, "claims.json")), unreadPath);
		await reattachAll(sessions, () => ({ rpc: rpc.PLAIN_LAUNCH, attach: () => {} }), () => false, () => new Set(["s-i-ended", "s-i-prompted", "s-i-working"]));
		const facts: SessionFacts = { pullRequests: [], worktree: null, branch: null, ship: null, land: null, issues: [], arenas: [], workspace: null, gone: false };
		expect(sessions.rows(() => facts).map(row => [row.instanceId, row.unread])).toEqual([
			["i-ended", { at: Date.parse("2026-11-02T10:00:12.000Z"), reply: "done" }],
			["i-prompted", { at: Date.parse("2026-11-02T10:00:20.000Z"), reply: null }],
			["i-working", null],
			["i-idle", null],
			["i-saved", { at: 5_000, reply: "Saved reply." }],
		]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

/**
 * A keeper that took the connection and is stuck: it records its pid as a keeper does, runs a job in a session of its
 * own as omp's background jobs do, prints that job's pid, listens, and never greets.
 */
// A keeper's Unix socket path must stay short, which tmpdir() on macOS is not.
const TMP = process.platform === "win32" ? tmpdir() : "/tmp";

const STUCK_KEEPER = `
import { writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { addressOf } from ${JSON.stringify(import.meta.resolve("../keeper-wire.ts"))};
const [socket, pidFile] = process.argv.slice(2);
writeFileSync(pidFile, String(process.pid));
if (process.platform === "win32") writeFileSync(socket, "");
const job = Bun.spawn([process.execPath, "-e", "await Bun.sleep(61_000)"], { detached: true, stdout: "ignore" });
createServer(() => {}).listen(addressOf(socket), () => console.log(job.pid));
`;

const alive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

test("a keeper that never greets is stopped with its job within the bound, then the socket opens and its session is interrupted", async () => {
	const dir = mkdtempSync(join(TMP, "ost-"));
	try {
		const socket = join(dir, "stuck.sock");
		writeFileSync(join(dir, "keeper.ts"), STUCK_KEEPER);
		const keeper = Bun.spawn([process.execPath, join(dir, "keeper.ts"), socket, pidFileOf(socket)], { stdout: "pipe" });
		const job = Number(new TextDecoder().decode((await keeper.stdout.getReader().read()).value));
		expect(alive(job)).toBe(true);
		const attach = keeperLink.attachKeeper;
		spyOn(keeperLink, "attachKeeper").mockImplementation((_dir, instanceId) => attach(dir, instanceId));
		spyOn(rpc, "keptSessions").mockReturnValue(["stuck"]);
		spyOn(console, "error").mockImplementation(() => {});
		const saved = join(dir, "interrupted.json");
		new InterruptedSessions(saved).setRunning(new Map([["s-stuck", true]]));
		flushJsonFiles();
		const interrupted = new InterruptedSessions(saved);

		const began = Date.now();
		const reattached = reattachAll(new LiveSessions(() => {}, undefined, join(dir, "unread.json")), () => ({ rpc: rpc.PLAIN_LAUNCH, attach: () => {} }), () => false, survived => interrupted.recover(survived));
		const notReattached = refuseUntil(reattached, "Still attaching.");
		expect(notReattached()?.status).toBe(503);
		await reattached;
		await keeper.exited;
		expect([Date.now() - began < 8_000, notReattached(), interrupted.has("s-stuck"), interrupted.stoppedMidTurn("s-stuck"), alive(job), readdirSync(dir).sort()]).toEqual([
			true,
			null,
			true,
			true,
			false,
			["interrupted.json", "keeper.ts"],
		]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 15_000);

/** Drives the production launcher and registry without starting an actual omp provider. */
function claimedStarter(
	sessions: LiveSessions,
	savedFile: string | null = null,
	factsFor: (sessionId: string) => SessionFacts = () => ({ pullRequests: [], worktree: null, branch: null, ship: null, land: null, issues: [], arenas: [], workspace: null, gone: false }),
	admit: (cwd: string) => Promise<void> = async () => {},
	restoreWorktree: (sessionIds: readonly string[]) => Promise<void> = async () => {},
) {
	return createStarter({
		sessions,
		pathFor: () => null,
		savedFile: () => savedFile,
		factsFor,
		onStarted: () => {},
		onRepair: () => {},
		onThread: () => {},
		workspaceOf: async cwd => cwd,
		joinProject: () => {},
		claimSteps: () => {},
		joinFor: () => ({ rpc: rpc.PLAIN_LAUNCH, attach: () => {} }),
		admit,
		restoreWorktree,
		privateSessions: fromPartial<PrivateSessions>({ holds: () => false }),
		watcherOf: () => null,
	});
}

function sessionForStart(instanceId: string, cwd: string): DashboardSession {
	return Object.setPrototypeOf(fromPartial<DashboardSession>({
		instanceId, cwd, pid: process.pid, sessionId: `s-${instanceId}`,
		finished: () => false,
		prompt: async () => {},
	}), DashboardSession.prototype);
}

/** A session that records each prompt it is sent, with how. */
function hearingSession(instanceId: string, cwd: string, heard: string[]): DashboardSession {
	return Object.setPrototypeOf(
		fromPartial<DashboardSession>({ ...sessionForStart(instanceId, cwd), prompt: async (_agent: unknown, text: string, _images: unknown, delivery: string) => void heard.push(`${instanceId} ${delivery} ${text}`) }),
		DashboardSession.prototype,
	);
}

const pr7 = { kind: "pull-request", pr: { owner: "acme", repo: "app", number: 7 } } as const;

test("a pull request fix finds the session running on it first, else the watcher and the ended sessions that kept it, newest first, and sends it as a follow-up", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-owner-"));
	try {
		const claimsFile = join(dir, "claims.json");
		const claims = new TaskClaims(claimsFile);
		for (const [instanceId, sessionId] of [["old", "s-old"], ["new", "s-new"]] as const) {
			claims.claim("/repo/.git", "pr:acme/app#7", instanceId, dir);
			claims.bind(instanceId, process.pid, sessionId, dir);
			claims.release(instanceId);
		}
		writeFileSync(join(dir, "s-old.jsonl"), "");
		writeFileSync(join(dir, "s-new.jsonl"), "");
		utimesSync(join(dir, "s-old.jsonl"), 1, 1);
		const heard: string[] = [];
		const sessions = new LiveSessions(() => {}, new TaskClaims(claimsFile));
		let watcher: string | null = null;
		const start = createStarter({
			sessions,
			pathFor: () => null,
			savedFile: id => (id === "s-old" || id === "s-new" ? join(dir, `${id}.jsonl`) : null),
			factsFor: () => ({ pullRequests: [], worktree: null, branch: null, ship: null, land: null, issues: [], arenas: [], workspace: null, gone: false }),
			onStarted: () => {},
			onRepair: () => {},
			onThread: () => {},
			workspaceOf: async cwd => cwd,
			joinProject: () => {},
			claimSteps: () => {},
			joinFor: () => ({ rpc: rpc.PLAIN_LAUNCH, attach: () => {} }),
			admit: async () => {},
			restoreWorktree: async () => {},
			privateSessions: fromPartial<PrivateSessions>({ holds: () => false }),
			watcherOf: () => watcher,
		});
		spyOn(git, "repositoryAt").mockResolvedValue("/repo/.git");
		spyOn(commands, "withPinnedSkill").mockImplementation(async (_cwd, _skill, prompt) => prompt);
		const fix = (number: number) => newSessionRequest(dir, "Fix CI", { subject: { kind: "pull-request", pr: { owner: "acme", repo: "app", number } }, branch: { kind: "work", name: "feature" }, reachOwner: true });
		expect(await start.ownersOf(fix(7))).toEqual(["s-new", "s-old"]);
		watcher = "s-watch";
		expect(await start.ownersOf(fix(7))).toEqual(["s-watch", "s-new", "s-old"]);
		expect(await start.ownersOf({ ...fix(7), reachOwner: false })).toEqual([]);
		expect(await start.ownersOf(fix(8))).toEqual(["s-watch"]);
		const owner = hearingSession("owner", dir, heard);
		sessions.add(owner, pr7);
		expect(await start.ownersOf(fix(7))).toEqual(["s-owner"]);
		expect(await start.followUp(owner, fix(7))).toEqual({ ok: true, instanceId: "owner", workspace: dir, prompt: null });
		expect(heard).toEqual(["owner followUp Fix CI"]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("simultaneous task launches across registries allow one writer before checkout, and ending releases the task", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-claim-"));
	try {
		const claims = join(dir, "claims.json");
		const firstSessions = new LiveSessions(() => {}, new TaskClaims(claims));
		const secondSessions = new LiveSessions(() => {}, new TaskClaims(claims));
		const first = claimedStarter(firstSessions);
		const second = claimedStarter(secondSessions);
		spyOn(git, "repositoryAt").mockResolvedValue("/repo/.git");
		const checkout = spyOn(git, "checkoutDir").mockResolvedValue(dir);
		spyOn(commands, "withPinnedSkill").mockImplementation(async (_cwd, _skill, prompt) => prompt);
		const spawn = spyOn(DashboardSession, "start").mockImplementation(async (id, cwd) => sessionForStart(id, cwd));
		const request = newSessionRequest(dir, "Implement the change", { subject: { kind: "pull-request", pr: { owner: "acme", repo: "app", number: 7 } }, branch: { kind: "existing", name: "work" } });
		const results = await Promise.all([first(request), second(request)]);
		expect(results.filter(result => result.ok)).toHaveLength(1);
		expect(results.filter(result => !result.ok)).toHaveLength(1);
		expect(spawn).toHaveBeenCalledTimes(1);
		expect(checkout).toHaveBeenCalledTimes(1);
		const result = results.find(result => result.ok);
		if (!result?.ok) throw new Error("One launch must own the task.");
		const registry = firstSessions.get(result.instanceId) ? firstSessions : secondSessions;
		registry.remove(result.instanceId);
		expect((await first(request)).ok).toBe(true);
		expect(spawn).toHaveBeenCalledTimes(2);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a failed spawn releases its claim, while distinct explicit tasks may intentionally share a checkout", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-claim-"));
	try {
		const start = claimedStarter(new LiveSessions(() => {}, new TaskClaims(join(dir, "claims.json"))));
		spyOn(git, "repositoryAt").mockResolvedValue("/repo/.git");
		spyOn(commands, "withPinnedSkill").mockImplementation(async (_cwd, _skill, prompt) => prompt);
		const spawn = spyOn(DashboardSession, "start").mockRejectedValueOnce(new Error("failed to spawn"));
		spawn.mockImplementation(async (id, cwd) => sessionForStart(id, cwd));
		const request = newSessionRequest(dir, "/ship https://github.com/acme/app/pull/7");
		expect(await start(request)).toMatchObject({ ok: false, error: expect.stringContaining("failed to spawn") });
		expect((await start(request)).ok).toBe(true);
		expect((await start(newSessionRequest(dir, "/ship https://github.com/acme/app/pull/7", { taskId: "app#7:tests-only" }))).ok).toBe(true);
		expect((await start(newSessionRequest(dir, "/ship https://github.com/acme/app/pull/7", { taskId: "app#7:server-only" }))).ok).toBe(true);
		expect((await start(newSessionRequest(dir, "Explain the unrelated architecture"))).ok).toBe(true);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a new session for a project joins it before its first message, and starts in no project when the project refuses the join", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-project-"));
	try {
		const heard: string[] = [];
		let refuse = false;
		const start = createStarter({
			sessions: new LiveSessions(() => {}, new TaskClaims(join(dir, "claims.json"))),
			pathFor: () => null,
			savedFile: () => null,
			factsFor: () => ({ pullRequests: [], worktree: null, branch: null, ship: null, land: null, issues: [], arenas: [], workspace: null, gone: false }),
			onStarted: () => {},
			onRepair: () => {},
			onThread: () => {},
			workspaceOf: async cwd => cwd,
			joinProject: (projectId, sessionId) => {
				if (refuse) throw new Error(`No project has id ${projectId}.`);
				heard.push(`join ${projectId} ${sessionId}`);
			},
			claimSteps: (projectId, stepIds, sessionId) => void heard.push(`claim ${projectId} ${stepIds.join(",")} ${sessionId}`),
			joinFor: () => ({ rpc: rpc.PLAIN_LAUNCH, attach: () => {} }),
			admit: async () => {},
			restoreWorktree: async () => {},
			privateSessions: fromPartial<PrivateSessions>({ holds: () => false }),
			watcherOf: () => null,
		});
		spyOn(git, "repositoryAt").mockResolvedValue("/repo/.git");
		spyOn(commands, "withPinnedSkill").mockImplementation(async (_cwd, _skill, prompt) => prompt);
		spyOn(DashboardSession, "start").mockImplementation(async (id, cwd) =>
			Object.setPrototypeOf(fromPartial<DashboardSession>({ ...sessionForStart(id, cwd), prompt: async (_queue: unknown, text: string) => void heard.push(`prompt ${text}`) }), DashboardSession.prototype),
		);
		const logged = spyOn(console, "error").mockImplementation(() => {});
		const request = newSessionRequest(dir, "Backfill the rows", { projectId: "p1", stepIds: ["s1", "s2"] });
		const joined = await start(request);
		expect(joined.ok).toBe(true);
		refuse = true;
		expect((await start(request)).ok).toBe(true);
		expect(heard).toEqual([expect.stringMatching(/^join p1 s-/), expect.stringMatching(/^claim p1 s1,s2 s-/), "prompt Backfill the rows", "prompt Backfill the rows"]);
		expect(logged).toHaveBeenCalledWith(expect.stringContaining("joins no project: No project has id p1."));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a start in a project with untrusted code spawns no omp, asks with the pieces, and releases its claim", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-trust-"));
	try {
		const ask: TrustAsk = { root: dir, rootDisplay: dir, code: [{ kind: "extension", id: ".omp/extensions/a.ts", name: ".omp/extensions/a.ts", hash: "h1", change: "new" }] };
		let trusted = false;
		const admit = mock(async (_cwd: string) => {
			if (!trusted) throw new UntrustedProjectError(ask);
		});
		const start = claimedStarter(new LiveSessions(() => {}, new TaskClaims(join(dir, "claims.json"))), null, undefined, admit);
		spyOn(git, "repositoryAt").mockResolvedValue("/repo/.git");
		spyOn(commands, "withPinnedSkill").mockImplementation(async (_cwd, _skill, prompt) => prompt);
		const keeper = spyOn(keeperLink, "startKeeper").mockRejectedValue(new Error("no omp should start"));
		const request = newSessionRequest(dir, "/ship https://github.com/acme/app/pull/7");
		expect(await start(request)).toEqual({ ok: false, error: untrustedText(ask), trust: ask });
		expect(admit).toHaveBeenCalledWith(dir);
		expect(keeper).not.toHaveBeenCalled();
		trusted = true;
		spyOn(DashboardSession, "start").mockImplementation(async (id, cwd) => sessionForStart(id, cwd));
		expect((await start(request)).ok).toBe(true);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a start whose admission fails spawns no omp and says why", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-trust-"));
	try {
		const start = claimedStarter(new LiveSessions(() => {}, new TaskClaims(join(dir, "claims.json"))), null, undefined, async cwd => { throw new Error(`Cannot check the agent code in ${cwd}: unreadable`); });
		spyOn(git, "repositoryAt").mockResolvedValue("/repo/.git");
		spyOn(commands, "withPinnedSkill").mockImplementation(async (_cwd, _skill, prompt) => prompt);
		const keeper = spyOn(keeperLink, "startKeeper").mockRejectedValue(new Error("no omp should start"));
		expect(await start(newSessionRequest(dir, "hello"))).toEqual({ ok: false, error: `Cannot start omp: Cannot check the agent code in ${dir}: unreadable` });
		expect(keeper).not.toHaveBeenCalled();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("resuming a saved session on a pull request claims the same task and refuses another session's claim before spawning", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-resume-"));
	try {
		const file = join(dir, "saved.jsonl");
		writeFileSync(file, `${JSON.stringify({ type: "session", cwd: dir })}\n`);
		const sessions = new LiveSessions(() => {}, new TaskClaims(join(dir, "claims.json")));
		const start = claimedStarter(sessions, file, () => ({ pullRequests: [{ owner: "acme", repo: "app", number: 7, link: "worked" }], worktree: null, branch: null, ship: null, land: null, issues: [], arenas: [], workspace: null, gone: false }));
		spyOn(git, "repositoryAt").mockResolvedValue("/repo/.git");
		expect(await sessions.reserveTask("pr:acme/app#7", "already-working", dir, () => { throw new Error("no running sessions"); })).toBeNull();
		const resume = spyOn(DashboardSession, "resume").mockImplementation(async (id) => sessionForStart(id, dir));
		expect(await start({ kind: "resume", sessionId: "saved" })).toMatchObject({
			ok: false,
			error: expect.stringContaining("pr:acme/app#7 is already claimed by"),
			owner: { here: true, instanceId: "already-working", sessionName: null, cwdDisplay: displayPath(dir) },
		});
		expect(resume).not.toHaveBeenCalled();
		sessions.releaseTask("already-working");
		expect((await start({ kind: "resume", sessionId: "saved" })).ok).toBe(true);
		expect(resume).toHaveBeenCalledTimes(1);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a session that a computer restart cut off resumes on its own task, though another program now has its process id", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-reboot-"));
	try {
		const path = join(dir, "claims.json");
		const file = join(dir, "saved.jsonl");
		writeFileSync(file, `${JSON.stringify({ type: "session", cwd: dir })}\n`);
		const claims = new TaskClaims(path, () => true);
		claims.claim("/repo/.git", "pr:acme/app#7", "cut-off", dir);
		claims.bind("cut-off", 12345, "saved", dir);
		spyOn(git, "repositoryAt").mockResolvedValue("/repo/.git");
		spyOn(DashboardSession, "resume").mockImplementation(async id => sessionForStart(id, dir));
		const resume = (bootedAt: number) => claimedStarter(new LiveSessions(() => {}, new TaskClaims(path, () => true, () => bootedAt)), file)({ kind: "resume", sessionId: "saved" });
		// The same boot: the process id is still the session's omp, so no second one writes its file.
		expect(await resume(0)).toMatchObject({ ok: false, error: expect.stringContaining("pr:acme/app#7 is already claimed by #session/saved") });
		expect((await resume(Date.now() + 1)).ok).toBe(true);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a running session blocks the resume of a pull request's owner only when it claimed or worked on that pull request, not when its messages name it", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-quoted-"));
	try {
		const file = join(dir, "saved.jsonl");
		writeFileSync(file, `${JSON.stringify({ type: "session", cwd: dir })}\n`);
		const linked = { owner: "acme", repo: "app", number: 120, link: "worked" } as const;
		let quoter: SessionFacts["pullRequests"] = [{ ...linked, named: true }];
		const factsFor = (sessionId: string): SessionFacts => ({ pullRequests: sessionId === "s-quoter" ? quoter : [{ ...linked, number: 99, named: true }, linked], worktree: null, branch: null, ship: null, land: null, issues: [], arenas: [], workspace: null, gone: false });
		spyOn(git, "repositoryAt").mockResolvedValue("/repo/.git");
		spyOn(DashboardSession, "resume").mockImplementation(async id => sessionForStart(id, dir));
		const resumeOwner = (claims: TaskClaims) => {
			const sessions = new LiveSessions(() => {}, claims);
			sessions.add(sessionForStart("quoter", dir), null);
			return claimedStarter(sessions, file, factsFor)({ kind: "resume", sessionId: "owner" });
		};
		const refused = { ok: false, error: expect.stringContaining("pr:acme/app#120 is already claimed by #session/s-quoter") };

		const claims = new TaskClaims(join(dir, "quoted.json"));
		const resumed = await resumeOwner(claims);
		expect(resumed.ok).toBe(true);
		expect(resumed.ok && claims.identityForInstance(resumed.instanceId)).toBe("pr:acme/app#120");

		const claimed = new TaskClaims(join(dir, "claimed.json"));
		claimed.claim("/repo/.git", "pr:acme/app#120", "quoter", dir);
		claimed.bind("quoter", process.pid, "s-quoter", dir);
		expect(await resumeOwner(claimed)).toMatchObject(refused);

		quoter = [linked];
		expect(await resumeOwner(new TaskClaims(join(dir, "worked.json")))).toMatchObject(refused);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a resume whose task lookup fails never starts an unclaimed writer", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-resume-"));
	try {
		const start = claimedStarter(new LiveSessions(() => {}, new TaskClaims(join(dir, "claims.json"))), join(dir, "saved.jsonl"), () => { throw new Error("facts unavailable"); });
		const resume = spyOn(DashboardSession, "resume");
		expect(await start({ kind: "resume", sessionId: "saved" })).toMatchObject({ ok: false, error: expect.stringContaining("facts unavailable") });
		expect(resume).not.toHaveBeenCalled();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("resuming a session whose worktree ending it removed adds that worktree back before omp starts, and refuses once its repository is gone", async () => {
	const parent = realpathSync(mkdtempSync(join(tmpdir(), "omp-start-restore-")));
	const inRepo = (cwd: string, ...args: string[]) => runChecked(["git", ...args], { cwd });
	try {
		const main = join(parent, "app");
		const worktree = join(parent, "app-wt", "topic");
		await inRepo(parent, "init", "-q", "-b", "main", main);
		await inRepo(main, "commit", "-q", "--allow-empty", "-m", "one");
		await inRepo(main, "worktree", "add", "-q", "-b", "topic", worktree);
		const file = join(parent, "saved.jsonl");
		writeFileSync(file, `${JSON.stringify({ type: "session", cwd: worktree })}\n`);
		const ended = new EndedWorktrees(join(parent, "ended-worktrees.json"));
		const removeCheckout = async (dir: string) => {
			await inRepo(main, "worktree", "remove", "--", dir);
			return { repository: join(main, ".git"), path: dir, removed: true, blockers: [], error: null };
		};
		await endSession({ sessionId: "saved", workDir: worktree, end: async () => {} }, removeCheckout, removed => ended.record("saved", removed));
		expect(existsSync(worktree)).toBe(false);
		const sessions = new LiveSessions(() => {}, new TaskClaims(join(parent, "claims.json")));
		const start = claimedStarter(sessions, file, undefined, undefined, async sessionIds => restoreEndedWorktree(ended.of(sessionIds)));
		const resume = spyOn(DashboardSession, "resume").mockImplementation(async id => {
			expect(existsSync(worktree)).toBe(true);
			return sessionForStart(id, worktree);
		});
		expect((await start({ kind: "resume", sessionId: "saved" })).ok).toBe(true);
		expect((await inRepo(worktree, "branch", "--show-current")).trim()).toBe("topic");

		await endSession({ sessionId: "saved", workDir: worktree, end: async () => {} }, removeCheckout, removed => ended.record("saved", removed));
		rmSync(main, { recursive: true, force: true });
		expect(await start({ kind: "resume", sessionId: "saved" })).toEqual({ ok: false, error: `Cannot resume: the repository ${displayPath(main)} of this session's worktree ${displayPath(worktree)} no longer exists` });
		expect(resume).toHaveBeenCalledTimes(1);
		expect(existsSync(worktree)).toBe(false);
	} finally {
		rmSync(parent, { recursive: true, force: true });
	}
});

/** One message entry of an omp session file. */
const messageLine = (id: string, parentId: string | null, time: string, role: "user" | "assistant", text: string): string =>
	JSON.stringify({ type: "message", id, parentId, timestamp: time, message: { role, content: [{ type: "text", text }], timestamp: Date.parse(time) } });

test("resuming a session that omp went on with in another file opens that copy, and refuses while the copy runs", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-continued-"));
	try {
		// As omp's `#moveOffSessionFile` writes them: the copy has a new id, names the original, holds its turns, and goes on.
		const original = join(dir, "2026-11-01T10-00-00-000Z_orig.jsonl");
		const copy = join(dir, "2026-11-01T10-05-00-000Z_copy.jsonl");
		const turn = [messageLine("m1", null, "2026-11-01T10:00:01.000Z", "user", "Hi"), messageLine("m2", "m1", "2026-11-01T10:00:02.000Z", "assistant", "Hello")];
		writeFileSync(original, `${[JSON.stringify({ type: "session", version: 3, id: "orig", timestamp: "2026-11-01T10:00:00.000Z", cwd: dir }), ...turn].join("\n")}\n`);
		writeFileSync(
			copy,
			`${[
				JSON.stringify({ type: "session", version: 3, id: "copy", timestamp: "2026-11-01T10:05:00.000Z", cwd: dir, parentSession: "orig", continuationOf: "orig" }),
				...turn,
				messageLine("m3", "m2", "2026-11-01T10:05:01.000Z", "user", "Carry on"),
			].join("\n")}\n`,
		);
		const sessions = new LiveSessions(() => {}, new TaskClaims(join(dir, "claims.json")));
		const start = claimedStarter(sessions, original);
		const resume = spyOn(DashboardSession, "resume").mockImplementation(async id => Object.setPrototypeOf({ ...sessionForStart(id, dir), sessionId: "copy" }, DashboardSession.prototype));
		expect((await start({ kind: "resume", sessionId: "orig" })).ok).toBe(true);
		expect(resume.mock.calls.map(([, file]) => file)).toEqual([copy]);
		expect(await start({ kind: "resume", sessionId: "orig" })).toEqual({ ok: false, error: "This session is already running." });
		expect(resume).toHaveBeenCalledTimes(1);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a terminal or pre-claim session already in the registry owns its explicit subject too", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-existing-"));
	try {
		const sessions = new LiveSessions(() => {}, new TaskClaims(join(dir, "claims.json")));
		sessions.add(fromPartial({ instanceId: "terminal-owner", sessionId: "s-terminal", cwd: dir, finished: () => false }), { kind: "pull-request", pr: { owner: "acme", repo: "app", number: 7 } });
		spyOn(git, "repositoryAt").mockResolvedValue("/repo/.git");
		const spawn = spyOn(DashboardSession, "start");
		const result = await claimedStarter(sessions)(newSessionRequest(dir, "/ship https://github.com/acme/app/pull/7"));
		expect(result).toMatchObject({ ok: false, error: expect.stringContaining("#session/s-terminal") });
		expect(spawn).not.toHaveBeenCalled();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("an explicit read-only PR review coexists with implementation, but duplicate launches of either role do not", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-review-role-"));
	try {
		const start = claimedStarter(new LiveSessions(() => {}, new TaskClaims(join(dir, "claims.json"))));
		spyOn(git, "repositoryAt").mockResolvedValue("/repo/.git");
		spyOn(commands, "withPinnedSkill").mockImplementation(async (_cwd, _skill, prompt) => prompt);
		const spawn = spyOn(DashboardSession, "start").mockImplementation(async (id, cwd) => sessionForStart(id, cwd));
		const subject = { kind: "pull-request" as const, pr: { owner: "acme", repo: "app", number: 7 } };
		const review = newSessionRequest(dir, "Review without modifying the implementation", { subject, reviewDraft: true });
		const implementation = newSessionRequest(dir, "Implement the requested changes", { subject });
		expect((await start(review)).ok).toBe(true);
		expect((await start(implementation)).ok).toBe(true);
		expect(await start(review)).toMatchObject({ ok: false, error: expect.stringContaining("review:pr:acme/app#7") });
		expect(await start(implementation)).toMatchObject({ ok: false, error: expect.stringContaining("pr:acme/app#7") });
		expect(spawn).toHaveBeenCalledTimes(2);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("an explicit independent task survives reattachment and ended-session resume ahead of inferred pull request subjects", async () => {
	const dir = mkdtempSync(join(TMP, "omp-start-independent-resume-"));
	try {
		const path = join(dir, "claims.json");
		const file = join(dir, "saved.jsonl");
		writeFileSync(file, `${JSON.stringify({ type: "session", cwd: dir })}\n`);
		const claims = new TaskClaims(path);
		claims.claim("/repo/.git", "task:app#7:tests-only", "original", dir);
		claims.bind("original", process.pid, "s-original", dir);
		const restarted = new LiveSessions(() => {}, new TaskClaims(path));
		restarted.add(sessionForStart("original", dir), { kind: "pull-request", pr: { owner: "acme", repo: "app", number: 7 } });
		spyOn(git, "repositoryAt").mockResolvedValue("/repo/.git");
		spyOn(commands, "withPinnedSkill").mockImplementation(async (_cwd, _skill, prompt) => prompt);
		spyOn(DashboardSession, "start").mockImplementation(async (id, cwd) => sessionForStart(id, cwd));
		const afterRestart = claimedStarter(restarted);
		expect((await afterRestart(newSessionRequest(dir, "/ship https://github.com/acme/app/pull/7"))).ok).toBe(true);
		expect((await afterRestart(newSessionRequest(dir, "/ship https://github.com/acme/app/pull/7", { taskId: "app#7:tests-only" }))).ok).toBe(false);
		restarted.remove("original");
		const resumedRegistry = new LiveSessions(() => {}, new TaskClaims(path));
		const resume = claimedStarter(resumedRegistry, file, () => ({ pullRequests: [{ owner: "acme", repo: "app", number: 7, link: "worked" }], worktree: null, branch: null, ship: null, land: null, issues: [], arenas: [], workspace: null, gone: false }));
		spyOn(DashboardSession, "resume").mockImplementation(async id => sessionForStart(id, dir));
		// The pull request's implementation still has its own live claim, but this saved session owns the independent test slice.
		expect((await resume({ kind: "resume", sessionId: "s-original" })).ok).toBe(true);
		expect((await resume(newSessionRequest(dir, "/ship https://github.com/acme/app/pull/7", { taskId: "app#7:tests-only" }))).ok).toBe(false);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
