/**
 * A Board task's **playground**: its branch's dev server, run as a service of omp's daemon that the Board task owns
 * rather than a session, so it keeps running after the session that marked the task done ends, until the user stops
 * it or the Board lands the branch. The daemon's list is the only record. See docs/architecture/board.md.
 */
import { worktreeOnBranch } from "../git";
import { ompDaemons, startOwnedService } from "../omp/daemons";
import type { BoardPlayground, BoardPlaygroundRequest, DevServerStart } from "../shared/processes";
import { type BoardTask, branchOf } from "../../templates/omp/agent/extensions/board/log";
import { isObject, type Parsed } from "../json";
import { startDevServer } from "./dev-server";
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

/** Starts, or restarts, Board task `task`'s playground in the worktree of `workspace`'s repository on `branch`, on `port` when given. */
export async function startPlayground({ task, workspace, branch }: BoardPlaygroundRequest, port?: number): Promise<DevServerStart> {
	const worktree = await worktreeOnBranch(workspace, branch);
	if (!worktree) return { fallback: `no worktree has ${branch} checked out` };
	await stopPlayground(task);
	return startDevServer(playgroundOwner(task), worktree.path, startOwnedService, port);
}

/**
 * Hands the **Start dev server** service of `sessionId`, a session of Board task `task` that is about to end, to the task:
 * it stops the session's and starts the playground on the same port, so the address the session gave keeps working.
 * Nothing happens when the task has no branch, already runs a playground, or the session runs no such service.
 */
export async function adoptPlayground(task: BoardTask, sessionId: string): Promise<void> {
	const branch = branchOf(task);
	if (branch === null) return;
	const daemons = ompDaemons();
	const units = await daemons.readServices();
	if (units.some(unit => unit.owner === playgroundOwner(task.id))) return;
	const dev = units.find(unit => unit.owner === sessionId && PORT.test(unit.key));
	if (!dev) return;
	await daemons.stopService(dev);
	await startPlayground({ task: task.id, workspace: task.workspace, branch }, Number(PORT.exec(dev.key)![1]));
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
