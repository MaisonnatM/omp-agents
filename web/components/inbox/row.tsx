/** A row of the Inbox list: what waits on you, how long it has, and why. */
import type { MoveId } from "../../../src/shared/moves";
import { workspaceName } from "../../../src/shared/workspaces";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { InboxItem } from "../../inbox-model";
import { hostLabel } from "../../labels";
import { PAGE_ICON } from "../../page-icons";
import { MOVES, reason } from "../../pull-requests-model";
import { Age } from "../age";

/** A status word's badge: its hue, one per kind, and whether it is urgent, which tints it stronger and colors its word. */
interface Tone {
	hue: string;
	urgent?: { text: string };
}

const ASKS: Tone = { hue: "var(--warning)", urgent: { text: "var(--warning-foreground)" } };
const WAITING: Tone = { hue: "var(--aui-cyan)" };
const FINISHED: Tone = { hue: "var(--aui-teal)" };

/** The moves an Inbox row can show, each with its own hue so the list reads at a glance. */
const MOVE_TONE: Partial<Record<MoveId, Tone>> = {
	review: { hue: "var(--info)" },
	merge: { hue: "var(--success)" },
	"fix-ci": { hue: "var(--destructive)", urgent: { text: "var(--destructive-foreground)" } },
	rebase: { hue: "var(--chart-3)" },
	reply: { hue: "var(--aui-pink)" },
	answer: { hue: "var(--chart-4)" },
};

/** Where `item` lives: its session's Workspace, or its pull request's repository. */
export const placeOf = (item: InboxItem): string => (item.kind === "session" ? workspaceName((item.host.workspace ?? item.host).cwdDisplay) : item.pr.repo);

/** What `item` waits on: its status word, the badge tone it takes, and why, in a few words. */
function statusOf(item: InboxItem): { word: string; tone?: Tone; why: string } {
	if (item.kind === "pull-request") return { word: MOVES[item.move].label, tone: MOVE_TONE[item.move], why: reason(item.pr, item.move) };
	const { wait, pr } = item;
	const about = pr ? `#${pr.number} · ` : "";
	if (wait.kind === "ask") return { word: "Asks you", tone: ASKS, why: `${about}${wait.request.title}` };
	if (wait.kind === "input") return { word: "Waiting for you", tone: WAITING, why: `${about}Waits for your next message` };
	return { word: "Finished", tone: FINISHED, why: `${about}${wait.turn.reply?.trim().split("\n")[0]?.trim() || "Ended its turn"}` };
}

/** The status word as a badge in its tone; an urgent one is tinted twice as strong, with its word in the hue's text color. */
function StatusBadge({ word, tone }: { word: string; tone?: Tone }) {
	const style = tone?.urgent ? { backgroundColor: `color-mix(in srgb, ${tone.hue} 30%, var(--background))`, color: tone.urgent.text } : undefined;
	return (
		<Badge size="compact" color={tone?.hue ?? "gray"} style={style} className="shrink-0">
			{word}
		</Badge>
	);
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
	const { word, tone, why } = statusOf(item);
	const KindIcon = item.kind === "session" ? PAGE_ICON.sessions : PAGE_ICON["pull-requests"];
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
			<span className="flex min-w-0 flex-1 flex-col gap-1">
				<span className="flex min-w-0 items-center gap-1.5">
					{unread && !open && <span className="sr-only">Unread: </span>}
					<KindIcon aria-label={item.kind === "session" ? "Session" : "Pull request"} className="size-3.5 shrink-0 text-muted-foreground" />
					<span className="min-w-0 flex-1 truncate text-sm font-medium">{item.kind === "session" ? hostLabel(item.host) : item.pr.title}</span>
				</span>
				<span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
					<StatusBadge word={word} tone={tone} />
					<span className="shrink-0">{placeOf(item)}</span>
					<span aria-hidden>·</span>
					<span className="min-w-0 flex-1 truncate">{why}</span>
					<Age at={item.since} compact className="shrink-0 text-2xs tabular-nums" />
				</span>
			</span>
		</button>
	);
}
