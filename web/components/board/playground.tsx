import { IconArrowRotateClockwise, IconArrowUpRight, IconPlay, IconStopCircle } from "central-icons";
import type { BoardPlayground, BoardPlaygroundRequest, DevServerStart } from "../../../src/shared/processes";
import { type BoardTask, branchOf } from "../../../templates/omp/agent/extensions/board/log";
import { errorText } from "../../../src/json";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { putJson } from "../../api";
import { activityControl } from "../../activity";
import { keyedStore } from "../../keyed-store";
import { createPolledStore } from "../../polled-store";
import { useShortcuts } from "../../shortcuts";
import { toasts } from "../toaster";

/** Every Board task's running playground, read every 5 seconds while a Board task with a branch shows. */
const playgroundsStore = createPolledStore<BoardPlayground[]>({ url: () => "/api/board/playgrounds", pollMs: 5_000 });

/** The Board tasks whose playground is starting, by id, so every place that shows it paints the start at once. */
const starting = keyedStore(false);

const putPlayground = (request: BoardPlaygroundRequest, action: "start" | "stop") => putJson<DevServerStart | { stopped: true }>("/api/board/playgrounds", { ...request, action });

const without = (task: number) => (list: BoardPlayground[]) => list.filter(each => each.task !== task);

/** Starts, or restarts, `request`'s playground; the starting state paints at once and the link once the server answers its port. */
async function start(request: BoardPlaygroundRequest): Promise<void> {
	const key = String(request.task);
	if (starting.get(key)) return;
	starting.set(key, true);
	playgroundsStore.update(without(request.task));
	try {
		const answer = (await putPlayground(request, "start")) as DevServerStart;
		if ("fallback" in answer) throw new Error(answer.fallback);
		playgroundsStore.update(list => [...without(request.task)(list), { task: request.task, port: answer.started.port, startedAt: Date.now() }]);
	} catch (error) {
		toasts({ title: "Cannot start the playground", description: errorText(error) });
		void playgroundsStore.refresh();
	} finally {
		starting.set(key, false);
	}
}

/** Stops `request`'s playground; it leaves the screen at once, and comes back with a toast if the server could not stop it. */
async function stop(request: BoardPlaygroundRequest): Promise<void> {
	playgroundsStore.update(without(request.task));
	try {
		await putPlayground(request, "stop");
	} catch (error) {
		toasts({ title: "Cannot stop the playground", description: errorText(error) });
		void playgroundsStore.refresh();
	}
}

/** Board task `task`'s playground as the page shows it: its address once it runs, or starting. */
function usePlayground(task: BoardTask): { request: BoardPlaygroundRequest | null; url: string | null; starting: boolean } {
	const branch = branchOf(task);
	const request = branch === null ? null : { task: task.id, workspace: task.workspace, branch };
	const port = playgroundsStore.usePolling(null, request !== null).read?.data.find(each => each.task === task.id)?.port ?? null;
	return { request, url: port === null ? null : `http://localhost:${port}`, starting: starting.use(String(task.id)) };
}

/** The address a running playground opens, `● localhost:36196 ↗`; the port is the one thing the row has to show. */
function PlaygroundLink({ url, className = "" }: { url: string; className?: string }) {
	return (
		<a
			{...activityControl("board.playground.open")}
			href={url}
			target="_blank"
			rel="noopener noreferrer"
			className={`flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 text-[13px] text-emerald-700 hover:bg-muted hover:underline dark:text-emerald-400 ${className}`}
		>
			<span aria-hidden className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
			<span className="truncate tabular-nums">{url.replace("http://", "")}</span>
			<IconArrowUpRight aria-hidden className="size-3.5 shrink-0" />
		</a>
	);
}

/**
 * The thread's playground row under the Board task: its link, with **Restart** and **Stop** on hover, while it runs or
 * starts; nothing when it is stopped, since **Start** sits in the task message's toolbar. It also gives the command menu
 * **Open playground**. The Board task owns the dev server, so it runs past its sessions until **Stop** or the Board lands the branch.
 */
export function PlaygroundBar({ task }: { task: BoardTask }) {
	const { request, url, starting: pending } = usePlayground(task);
	useShortcuts({ openPlayground: url ? () => void window.open(url, "_blank", "noopener,noreferrer") : undefined });
	if (!request || (!url && !pending)) return null;
	return (
		<div className="group/playground flex h-7 items-center gap-0.5 px-5 pb-1">
			{pending ? (
				<span className="flex items-center gap-1.5 px-1 text-[13px] text-muted-foreground">
					<span aria-hidden className="size-1.5 shrink-0 animate-pulse rounded-full bg-muted-foreground" />
					Starting playground…
				</span>
			) : (
				url && (
					<>
						<PlaygroundLink url={url} />
						<span className="flex opacity-0 transition-opacity group-focus-within/playground:opacity-100 group-hover/playground:opacity-100">
							<Tooltip content="Restart playground">
								<Button {...activityControl("board.playground.start")} variant="ghost" size="icon-xs" aria-label="Restart playground" onClick={() => void start(request)}>
									<IconArrowRotateClockwise />
								</Button>
							</Tooltip>
							<Tooltip content="Stop playground">
								<Button {...activityControl("board.playground.stop")} variant="ghost" size="icon-xs" aria-label="Stop playground" onClick={() => void stop(request)}>
									<IconStopCircle />
								</Button>
							</Tooltip>
						</span>
					</>
				)
			)}
		</div>
	);
}

/** **Start playground** in a Board task message's hover toolbar, for a task with a branch whose playground does not run. */
export function StartPlaygroundButton({ task, disabled }: { task: BoardTask; disabled: boolean }) {
	const { request, url, starting: pending } = usePlayground(task);
	if (!request || url || pending) return null;
	return (
		<Tooltip content="Start playground">
			<Button {...activityControl("board.playground.start")} variant="ghost" size="icon-xs" aria-label="Start playground" disabled={disabled} onClick={() => void start(request)}>
				<IconPlay />
			</Button>
		</Tooltip>
	);
}

/** The running playground's link in a Board task's row of the main message list, so it opens in one click without the thread. */
export function PlaygroundListLink({ task }: { task: BoardTask }) {
	const { url } = usePlayground(task);
	return url && <PlaygroundLink url={url} className="mt-1" />;
}
