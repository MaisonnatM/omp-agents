/** A reply's thread controls, named as ChatGPT names a branch: the button that starts a thread on it, and the chip under it that opens its threads, which the sidebar also lists. */
import type { View } from "../../src/shared/sessions";
import { Button } from "@/components/ui/button";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { useIcon } from "@/lib/icon-context";
import { age } from "../labels";
import type { ReplyThreads } from "../threads";
import { useMinute } from "../use-minute";

export function ThreadButton({ starting, disabled, onThread }: { starting: boolean; disabled: boolean; onThread: () => void }) {
	const BubbleIcon = useIcon("message-circle");
	const LoaderIcon = useIcon("loader");
	const button = (
		<Button
			variant="ghost"
			size="icon-compact"
			aria-label={starting ? "Starting a branch" : "Branch in new chat"}
			aria-busy={starting || undefined}
			disabled={disabled}
			data-thread-start
			onClick={onThread}
		>
			{starting ? <LoaderIcon className="animate-spin" /> : <BubbleIcon />}
		</Button>
	);
	return <Tooltip content={starting ? "Starting a branch…" : "Branch in new chat"} disabled={disabled} delayDuration={QUICK_TOOLTIP_DELAY}>{button}</Tooltip>;
}

/** What a reply's thread chip reads: "Branch · 2 replies · 5m ago", or "Branch" while its one thread has no reply yet. */
function threadLabel({ count, replies, lastActivityAt }: ReplyThreads, now: number): string {
	const branches = count === 1 ? "Branch" : `${count} branches`;
	if (replies === 0) return branches;
	const label = `${branches} · ${replies} ${replies === 1 ? "reply" : "replies"}`;
	return lastActivityAt === null ? label : `${label} · ${age(lastActivityAt, { compact: true, now })} ago`;
}

/** The threads started on a reply, under it; a click opens the newest beside this pane. */
export function ThreadChip({ threads, onOpen }: { threads: ReplyThreads; onOpen: (view: View) => void }) {
	const BubbleIcon = useIcon("message-circle");
	const now = useMinute();
	return (
		<Button variant="ghost" size="xs" iconLeft className="self-start text-muted-foreground [&_svg]:size-3.5" data-thread-chip onClick={() => onOpen(threads.open)}>
			<BubbleIcon />
			{threadLabel(threads, now)}
		</Button>
	);
}
