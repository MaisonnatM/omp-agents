/** A row of the Inbox list: what waits on you, how long it has, and why. */
import type { MoveId } from "../../../src/shared/moves";
import { workspaceName } from "../../../src/shared/workspaces";
import { cn } from "@/lib/utils";
import type { InboxItem } from "../../inbox-model";
import { hostLabel } from "../../labels";
import { MOVES, reason } from "../../pull-requests-model";
import { Age } from "../age";

/** The moves whose word takes a color, the ones a pull request list colors as needing more than a look. */
const MOVE_COLOR: Partial<Record<MoveId, string>> = {
	merge: "text-success-foreground",
	"fix-ci": "text-destructive-foreground",
	rebase: "text-warning-foreground",
};

/** Where `item` lives: its session's Workspace, or its pull request's repository. */
export const placeOf = (item: InboxItem): string => (item.kind === "session" ? workspaceName((item.host.workspace ?? item.host).cwdDisplay) : item.pr.repo);

/** What `item` waits on: its status word, the color it takes when it needs attention, and why, in a few words. */
function statusOf(item: InboxItem): { word: string; color?: string; why: string } {
	if (item.kind === "pull-request") return { word: MOVES[item.move].label, color: MOVE_COLOR[item.move], why: reason(item.pr, item.move) };
	const { wait, pr } = item;
	const about = pr ? `#${pr.number} · ` : "";
	if (wait.kind === "ask") return { word: "Asks you", color: "text-warning-foreground", why: `${about}${wait.request.title}` };
	if (wait.kind === "input") return { word: "Waiting for you", why: `${about}Waits for your next message` };
	return { word: "Finished", why: `${about}${wait.turn.reply?.trim().split("\n")[0]?.trim() || "Ended its turn"}` };
}

interface InboxRowProps {
	item: InboxItem;
	open: boolean;
	unread: boolean;
	/** Each mounted row's button by its item's key, which the page scrolls to the open one. */
	rows: Map<string, HTMLButtonElement>;
	onOpen: () => void;
}

export function InboxRow({ item, open, unread, rows, onOpen }: InboxRowProps) {
	const { word, color, why } = statusOf(item);
	return (
		<button
			type="button"
			ref={element => {
				if (element) rows.set(item.key, element);
				return () => {
					rows.delete(item.key);
				};
			}}
			aria-current={open || undefined}
			onClick={onOpen}
			className={cn(
				"flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring",
				open && "bg-accent hover:bg-accent",
			)}
		>
			<span aria-hidden className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", unread && !open ? "bg-info" : "bg-transparent")} />
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="flex items-baseline gap-2">
					{unread && !open && <span className="sr-only">Unread: </span>}
					<span className="min-w-0 flex-1 truncate text-sm font-medium">{item.kind === "session" ? hostLabel(item.host) : item.pr.title}</span>
					<Age at={item.since} compact className="shrink-0 text-2xs text-muted-foreground tabular-nums" />
				</span>
				<span className="flex min-w-0 items-baseline gap-1.5 text-xs text-muted-foreground">
					<span className={cn("shrink-0 font-medium", color ?? "text-foreground")}>{word}</span>
					<span aria-hidden>·</span>
					<span className="shrink-0">{placeOf(item)}</span>
					<span aria-hidden>·</span>
					<span className="min-w-0 truncate">{why}</span>
				</span>
			</span>
		</button>
	);
}
