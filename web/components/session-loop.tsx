/** The conversation header's Loop badge, shown while omp's `/loop` is on. */
import type { SessionLoop } from "../../src/shared/session-controls";
import { Badge } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/tooltip";
import { durationWords } from "../labels";
import { useCountdownNow } from "../use-minute";

const MEANING: Record<SessionLoop["state"], string> = {
	waiting: "Your next prompt repeats after each turn.",
	running: "Repeats your prompt after each turn.",
	paused: "Your next prompt repeats and starts the loop again.",
};

function limitText(limit: NonNullable<SessionLoop["limit"]>, now: number): string {
	if (limit.kind === "repeats") return `${limit.done} of ${limit.total}`;
	const left = limit.deadline - now;
	if (left <= 0) return "time is up";
	// Seconds would only tick for the eye while whole minutes are left.
	return `${durationWords(left > 60_000 ? Math.ceil(left / 60_000) * 60_000 : left)} left`;
}

/** A session's loop in its header: its state, how far it is to its limit, and the command it checks, cut to fit; the tooltip holds it whole. */
export function SessionLoopBadge({ loop }: { loop: SessionLoop }) {
	const { state, limit, condition } = loop;
	const now = useCountdownNow(limit?.kind === "time" ? limit.deadline : null);
	const progress = limit && limitText(limit, now);
	const check = condition && `${condition.until ? "until" : "while"} ${condition.command} passes`;
	return (
		<Tooltip content={[MEANING[state], progress && (limit.kind === "repeats" ? `${progress} repeats done.` : `Time limit: ${progress}.`), check && `Continues ${check}.`].filter(Boolean).join(" ")} side="bottom">
			<span tabIndex={0} className="flex min-w-0 max-w-80 shrink items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
				<Badge variant="dot" size="compact" color={state === "running" ? "green" : "gray"} className="min-w-0 max-w-full [&>span:last-child]:min-w-0">
					<span className="flex min-w-0 items-center gap-1">
						<span className="shrink-0">Loop · {state}</span>
						{progress && <span className="shrink-0 tabular-nums text-muted-foreground">· {progress}</span>}
						{check && <span className="min-w-0 truncate text-muted-foreground">· {check}</span>}
					</span>
				</Badge>
			</span>
		</Tooltip>
	);
}
