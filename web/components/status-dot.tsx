/** `StatusDot`, the colored dot that shows a session's or subagent's status. */
import type { AgentStatus, HostStatus } from "../../src/shared/sessions";
import { cn } from "@/lib/utils";

/**
 * What a sidebar row says of its session: whether it needs you, from `waitOf`, before its raw status. `idle` is a
 * finished turn you have not looked at, `read` one you have, and `busy` a turn in progress; a session waiting on its
 * subagents or on a scheduled check, from `awaitsSubagents` and `awaitsScheduled`, needs nothing from you.
 */
export type RowStatus = HostStatus | "read" | "busy" | "awaiting-subagents" | "awaiting-scheduled";
type Status = RowStatus | AgentStatus;

const DOTS: Record<Status, { label: string; className: string | null }> = {
	// Outside the rows a running agent draws no dot and takes no space; only an idle one, waiting on you, lights up.
	working: { label: "working", className: null },
	running: { label: "running", className: null },
	busy: { label: "working", className: "bg-muted-foreground/40 motion-safe:animate-pulse" },
	read: { label: "done", className: null },
	"awaiting-subagents": { label: "waiting on subagents", className: null },
	"awaiting-scheduled": { label: "waiting on a scheduled check", className: null },
	"needs-input": { label: "needs input", className: "bg-amber-500 shadow-[0_0_0_2px] shadow-amber-500/30" },
	idle: { label: "Done, ready for review", className: "bg-blue-500 shadow-[0_0_0_2px] shadow-blue-500/25" },
	parked: { label: "parked", className: "border border-muted-foreground/60" },
	aborted: { label: "aborted", className: "bg-red-500/70" },
	unknown: { label: "status unknown", className: "border border-dashed border-muted-foreground/60" },
};

export const statusLabel = (status: Status): string => DOTS[status].label;

/** Whether `status` draws a dot; a running agent's draws none. */
export const drawsDot = (status: Status): boolean => DOTS[status].className !== null;

/** Exactly the dot's width: its halo spills into the row's gap rather than widening it. */
export function StatusDot({ status }: { status: Status }) {
	const { label, className } = DOTS[status];
	// `sr-only` is absolutely positioned, so the row's flex gap skips it and the title sits flush.
	if (className === null) return <span className="sr-only">{label}</span>;
	return (
		<span className="flex h-4 w-1.5 shrink-0 items-center" role="img" aria-label={label}>
			<span className={cn("size-1.5 rounded-full", className)} />
		</span>
	);
}
