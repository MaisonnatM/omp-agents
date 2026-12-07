/** `StatusDot`, the colored dot that shows a live session's or a subagent's status. */
import type { AgentStatus } from "../../src/shared/sessions";
import { cn } from "@/lib/utils";
import type { RowStatus } from "../attention";

type Status = RowStatus | AgentStatus;
type Dot = { label: string; className: string | null };

const BLUE = "bg-info shadow-[0_0_0_2px] shadow-info/25";

/** A live session's dot, from `rowStatusOf`: only a question and a turn you have not read light up; a working one pulses muted. */
const ROW_DOTS: Record<RowStatus, Dot> = {
	working: { label: "working", className: "bg-muted-foreground/40 motion-safe:animate-pulse" },
	read: { label: "done", className: null },
	"awaiting-subagents": { label: "waiting on subagents", className: null },
	"awaiting-scheduled": { label: "waiting on a scheduled check", className: null },
	asleep: { label: "asleep · waiting for memory", className: null },
	"needs-input": { label: "needs input", className: "bg-warning shadow-[0_0_0_2px] shadow-warning/30" },
	unread: { label: "ready for review", className: BLUE },
	unknown: { label: "status unknown", className: "border border-dashed border-muted-foreground/60" },
};

/** A subagent's dot: a running one needs nothing from you, so it draws none and takes no space; only an idle one, waiting on you, lights up. */
const AGENT_DOTS: Record<AgentStatus, Dot> = {
	running: { label: "running", className: null },
	idle: { label: "idle", className: BLUE },
	parked: { label: "parked", className: "border border-muted-foreground/60" },
	aborted: { label: "aborted", className: "bg-destructive/70" },
};

const DOTS: Record<Status, Dot> = { ...ROW_DOTS, ...AGENT_DOTS };

export const statusLabel = (status: Status): string => DOTS[status].label;

/** Whether `status` draws a dot; a running agent's draws none. */
export const drawsDot = (status: Status): boolean => DOTS[status].className !== null;

/** Exactly the dot's width: its halo spills into the row's gap rather than widening it. `label` replaces the status's words, as for a group's dot. */
export function StatusDot({ status, label: words }: { status: Status; label?: string }) {
	const { className } = DOTS[status];
	const label = words ?? DOTS[status].label;
	// `sr-only` is absolutely positioned, so the row's flex gap skips it and the title sits flush.
	if (className === null) return <span className="sr-only">{label}</span>;
	return (
		<span className="flex h-4 w-1.5 shrink-0 items-center" role="img" aria-label={label}>
			<span className={cn("size-1.5 rounded-full", className)} />
		</span>
	);
}
