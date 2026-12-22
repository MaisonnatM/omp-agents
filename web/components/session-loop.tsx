/** The conversation header's Loop badge, shown while omp's `/loop` is on. */
import { IconPause } from "central-icons";
import type { SessionLoop } from "../../src/shared/session-controls";
import { Badge } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/tooltip";
import { durationWords } from "../labels";
import { useCountdownNow } from "../use-minute";

const STATE = {
	waiting: { label: "Waiting", meaning: "Your next prompt repeats after each turn." },
	running: { label: "Running", meaning: "Repeats your prompt after each turn." },
	paused: { label: "Paused", meaning: "Your next prompt repeats and starts the loop again." },
} as const;

/** What stands in the badge's dot; a running loop keeps the green dot. */
const MARK = {
	waiting: <span aria-hidden className="size-1.5 shrink-0 rounded-full border border-muted-foreground" />,
	running: undefined,
	paused: <IconPause aria-hidden className="size-3 shrink-0 text-warning-foreground" />,
} as const;

/** `left` ms in words; seconds show only in the last minute, since they would tick all along. */
const timeLeft = (left: number): string => `${durationWords(left > 60_000 ? Math.ceil(left / 60_000) * 60_000 : left)} left`;

/**
 * A session's loop in its header: its state, how far it is to its limit, and the command it checks, cut to fit; the tooltip holds it whole.
 * A narrower header drops the command, then the limit, then all but the state's mark, so the badge adds no row to it.
 */
export function SessionLoopBadge({ loop: { state, limit, condition } }: { loop: SessionLoop }) {
	const now = useCountdownNow(limit?.kind === "time" ? limit.deadline : null);
	const timeUp = limit?.kind === "time" && limit.deadline <= now;
	const label = timeUp ? "Time's up" : STATE[state].label;
	const progress = !limit || timeUp ? null : limit.kind === "repeats" ? `${limit.done} of ${limit.total}` : timeLeft(limit.deadline - now);
	const word = condition?.until ? "until" : "while";
	return (
		<Tooltip
			side="bottom"
			content={
				<>
					{timeUp ? "The loop's time limit passed, so it stops repeating." : STATE[state].meaning}
					{progress && ` ${progress}${limit?.kind === "repeats" ? " repeats done" : ""}.`}
					{condition && (
						<>
							{` Continues ${word} `}
							<code className="font-mono break-words">{condition.command}</code> passes.
						</>
					)}
				</>
			}
		>
			<span
				tabIndex={0}
				role="group"
				aria-label={["Loop", label, progress, condition && `${word} ${condition.command} passes`].filter(Boolean).join(", ")}
				className="flex max-w-52 min-w-0 shrink-0 items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring @[51rem]/header:shrink @4xl/header:max-w-64"
			>
				<Badge variant="dot" size="compact" color="green" mark={MARK[state]} className="max-w-full min-w-0 [&>span:last-child]:min-w-0 @max-xs/header:[&>span:last-child]:hidden">
					<span className="flex min-w-0 items-center gap-1">
						<span className="shrink-0">Loop · {label}</span>
						{progress && <span className="shrink-0 font-normal tabular-nums @max-xl/header:hidden">· {progress}</span>}
						{condition && (
							<span className="min-w-0 truncate font-normal @max-[51rem]/header:hidden">
								· {word} {condition.command} passes
							</span>
						)}
					</span>
				</Badge>
			</span>
		</Tooltip>
	);
}
