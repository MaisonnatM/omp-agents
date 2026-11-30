import { IconArrowRotateClockwise, IconPlay, IconSquareArrowTopRight, IconStopCircle } from "central-icons";
import type { BoardPlayground, BoardPlaygroundRequest, DevServerStart } from "../../../src/shared/processes";
import { type BoardTask, branchOf } from "../../../templates/omp/agent/extensions/board/log";
import { Button } from "@/components/ui/button";
import { putJson } from "../../api";
import { activityControl } from "../../activity";
import { createPolledStore } from "../../polled-store";
import { useAction } from "../../use-action";
import { toasts } from "../toaster";

/** Every Board task's running playground, read every 5 seconds while a thread shows. */
const playgroundsStore = createPolledStore<BoardPlayground[]>({ url: () => "/api/board/playgrounds", pollMs: 5_000 });

const putPlayground = (request: BoardPlaygroundRequest, action: "start" | "stop") => putJson<DevServerStart | { stopped: true }>("/api/board/playgrounds", { ...request, action });

/**
 * The thread's playground chip: the Board task branch's dev server, which the Board task owns, so it keeps running
 * after its sessions end until **Stop** or the Board lands the branch. **Start** or **Restart** runs it in the branch's worktree.
 */
export function PlaygroundChip({ task }: { task: BoardTask }) {
	const branch = branchOf(task);
	const playground = playgroundsStore.usePolling(null, branch !== null).read?.data.find(each => each.task === task.id) ?? null;
	const request: BoardPlaygroundRequest | null = branch === null ? null : { task: task.id, workspace: task.workspace, branch };
	const start = useAction(async () => {
		if (!request) return;
		const answer = (await putPlayground(request, "start")) as DevServerStart;
		await playgroundsStore.refresh();
		if ("fallback" in answer) throw new Error(answer.fallback);
		toasts({ title: `Playground running on http://localhost:${answer.started.port}`, description: answer.started.command });
	}, "Cannot start the playground");
	const stop = useAction(async () => {
		if (!request) return;
		await putPlayground(request, "stop");
		await playgroundsStore.refresh();
	}, "Cannot stop the playground");
	if (!request) return null;
	const url = playground && `http://localhost:${playground.port}`;
	const busy = start.pending || stop.pending;
	return (
		<div className="mx-5 mt-1 mb-2">
			<div className="flex w-fit max-w-full items-center gap-2 rounded-lg border border-border bg-background py-1 pr-1 pl-3 text-[13px]">
				<span aria-hidden className={`size-2 shrink-0 rounded-full ${url ? "bg-emerald-500" : "bg-muted-foreground/40"}`} />
				<span className="truncate text-muted-foreground">
					{start.pending ? "Starting playground…" : url ? (
						<>
							Playground running · <span className="text-foreground tabular-nums">{url.replace("http://", "")}</span>
						</>
					) : (
						<>
							Playground stopped · <span className="font-mono text-[12px]">{branch}</span>
						</>
					)}
				</span>
				{url && (
					<Button {...activityControl("board.playground.open")} variant="ghost" size="xs" disabled={busy} onClick={() => window.open(url, "_blank", "noopener,noreferrer")}>
						<IconSquareArrowTopRight />
						Open
					</Button>
				)}
				<Button {...activityControl("board.playground.start")} variant="ghost" size="xs" disabled={busy} onClick={() => start.run()}>
					{url ? <IconArrowRotateClockwise /> : <IconPlay />}
					{url ? "Restart" : "Start"}
				</Button>
				{url && (
					<Button {...activityControl("board.playground.stop")} variant="ghost" size="xs" disabled={busy} onClick={() => stop.run()}>
						<IconStopCircle />
						Stop
					</Button>
				)}
			</div>
		</div>
	);
}
