/**
 * A Board task's **playground**: its branch's dev server, run as a service of omp's daemon that the Board task owns
 * rather than a session, so it keeps running after the session that marked the task done ends, until the user stops
 * it or the Board lands the branch. The daemon's list is the only record. See docs/architecture/board.md.
 */
import { worktreeOnBranch } from "../git";
import { ompDaemons, startOwnedService } from "../omp/daemons";
import type { UnitSnapshot } from "../omp/module-types/processes";
import { descendants, OMP_WORKER_PREFIX, type ProcessTable, readProcessTable } from "../process-census";
import type { BoardPlayground, BoardPlaygroundRequest, DevServerStart } from "../shared/processes";
import { type BoardTask, branchOf } from "../../templates/omp/agent/extensions/board/log";
import { isObject, type Parsed } from "../json";
import { startDevServer } from "./dev-server";
import { readListeningPorts } from "./session-processes";
import { checked } from "./http";
import type { RouteKit, Routes } from "./route-kit";

/** The owner a Board task's playground names on the daemon, never an omp session id, so no session's cleanup stops it. */
export const playgroundOwner = (task: number): string => `board-task-${task}`;

const OWNER = /^board-task-(\d+)$/;
const PORT = /^dev-(\d+)$/;

/** Every Board task's running playground, by the daemon's list. */
export async function listPlaygrounds(): Promise<BoardPlayground[]> {
	return (await ompDaemons().readServices()).flatMap(unit => {
		const task = OWNER.exec(unit.owner ?? "")?.[1];
		const port = PORT.exec(unit.key)?.[1];
		return task && port ? [{ task: Number(task), port: Number(port), startedAt: unit.startedAt }] : [];
	});
}

/** Stops Board task `task`'s playground, if one runs. */
export async function stopPlayground(task: number): Promise<void> {
	const daemons = ompDaemons();
	const owner = playgroundOwner(task);
	await Promise.all((await daemons.readServices()).filter(unit => unit.owner === owner).map(unit => daemons.stopService(unit)));
}

/**
 * Starts, or restarts, Board task `task`'s playground in the worktree of `workspace`'s repository on `branch`, on `port`
 * when given; `replace` stops the task's running playground first.
 */
export async function startPlayground({ task, workspace, branch }: BoardPlaygroundRequest, port?: number, replace = true): Promise<DevServerStart> {
	const worktree = await worktreeOnBranch(workspace, branch);
	if (!worktree) return { fallback: `no worktree has ${branch} checked out` };
	if (replace) await stopPlayground(task);
	return startDevServer(playgroundOwner(task), worktree.path, startOwnedService, port);
}

/** The command of a service a session's bash tool started: what follows `--` in omp's shell worker's command line; `null` for any other service. */
export function sessionCommandOf(command: string | undefined): string | null {
	if (!command?.includes(OMP_WORKER_PREFIX)) return null;
	const at = command.indexOf(" -- ");
	return at < 0 ? null : command.slice(at + 4).trim() || null;
}

/** The first TCP port `unit`'s processes, or the processes under them, listen on; `null` when none does. */
function portOf(unit: UnitSnapshot, table: ProcessTable, ports: Map<number, number[]>): number | null {
	for (const pid of unit.pids) {
		for (const each of [pid, ...descendants(table, pid).keys()]) {
			const port = ports.get(each)?.[0];
			if (port !== undefined) return port;
		}
	}
	return null;
}

/**
 * Hands the dev servers of `sessionId`, a session of Board task `task` that is about to end, to the task, so every
 * address the session gave keeps working: the end of the session would stop them. Each **Start dev server** service
 * (`dev-<port>`), and each service the session's bash tool started that listens on a port, stops and starts again as
 * the task's playground on the same port. Nothing happens when the task has no branch.
 */
export async function adoptPlayground(task: BoardTask, sessionId: string): Promise<void> {
	const branch = branchOf(task);
	if (branch === null) return;
	const daemons = ompDaemons();
	const owned = (await daemons.readServices()).filter(unit => unit.owner === sessionId);
	if (owned.length === 0) return;
	const [table, ports] = await Promise.all([readProcessTable(), readListeningPorts()]);
	for (const unit of owned) {
		const dev = PORT.exec(unit.key)?.[1];
		if (dev) {
			await daemons.stopService(unit);
			await startPlayground({ task: task.id, workspace: task.workspace, branch }, Number(dev), false);
			continue;
		}
		const command = sessionCommandOf(unit.command);
		const port = table && ports ? portOf(unit, table, ports) : null;
		if (command === null || !unit.cwd || port === null) continue;
		await daemons.stopService(unit);
		const outcome = await startOwnedService(unit.cwd, playgroundOwner(task.id), { name: `dev-${port}`, command, env: { PORT: String(port) }, readyPort: port });
		if ("ended" in outcome) console.error(`omp-agents: ${unit.key} of Board task #${task.id} did not start again as its playground: ${outcome.ended}`);
	}
}

function parseRequest(value: unknown): Parsed<BoardPlaygroundRequest & { action: "start" | "stop" }> {
	if (!isObject(value)) return null;
	const { task, workspace, branch, action } = value;
	return Number.isInteger(task) && typeof workspace === "string" && typeof branch === "string" && (action === "start" || action === "stop")
		? { ok: { task: task as number, workspace, branch, action } }
		: null;
}

/** `GET /api/board/playgrounds` lists the running playgrounds; `PUT` with `{ task, workspace, branch, action }` starts, restarts, or stops one. */
export function boardPlaygroundRoutes({ get, write }: RouteKit): Routes {
	return {
		"/api/board/playgrounds": {
			GET: get(async () => Response.json(await listPlaygrounds())),
			PUT: write(
				body => checked(parseRequest(body), "Expected { task, workspace, branch, action: start or stop }"),
				async request => (request.action === "stop" ? stopPlayground(request.task).then(() => ({ stopped: true })) : startPlayground(request)),
			),
		},
	};
}
