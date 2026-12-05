/** A row of the Inbox list: what waits on you, how long it has, and why. */
import type { MoveId } from "../../../src/shared/moves";
import type { ProgramStatus } from "../../../src/shared/program-status";
import { Badge } from "@/components/ui/badge";
import { activityControl } from "../../activity";
import { cn } from "@/lib/utils";
import { type InboxItem, placeOf, statusLabel } from "../../inbox-model";
import { hostLabel } from "../../labels";
import { PAGE_ICON } from "../../page-icons";
import { reason } from "../../pull-requests-model";
import { Age } from "../age";
import { PersonPicture, STATE_ICON } from "../pull-requests/avatars";
import { StatusDot } from "../status-dot";
import { programDotStatus, programStatusSummary } from "../terminal/program-status";

/** A status word's badge: its hue, one per kind so the list reads at a glance, and `strong` for the urgent ones. */
interface Tone {
	hue: string;
	strong?: boolean;
}

const ASKS: Tone = { hue: "var(--warning)", strong: true };
const WAITING: Tone = { hue: "var(--aui-cyan)" };
const FINISHED: Tone = { hue: "var(--aui-teal)" };
const PROGRAM_TONE: Record<"blocked" | "error" | "done", Tone> = { blocked: ASKS, error: { hue: "var(--destructive)", strong: true }, done: FINISHED };

/** The moves an Inbox row can show, each with its own hue. */
const MOVE_TONE: Partial<Record<MoveId, Tone>> = {
	review: { hue: "var(--info)" },
	merge: { hue: "var(--success)" },
	"fix-ci": { hue: "var(--destructive)", strong: true },
	rebase: { hue: "var(--chart-3)" },
	reply: { hue: "var(--aui-pink)" },
	answer: { hue: "var(--chart-4)" },
};

/** What `item` waits on: the badge tone its status word takes, and why, in a few words. */
function statusOf(item: InboxItem): { tone?: Tone; why: string } {
	if (item.kind === "pull-request") return { tone: MOVE_TONE[item.move], why: reason(item.pr, item.move) };
	if (item.kind === "program") return { tone: PROGRAM_TONE[item.record.state], why: item.record.msg?.split("\n")[0]?.trim() || programStatusSummary(item.record) };
	const { wait, pr } = item;
	const about = pr ? `#${pr.number} · ` : "";
	if (wait.kind === "ask") return { tone: ASKS, why: `${about}${wait.request.title}` };
	if (wait.kind === "input") return { tone: WAITING, why: `${about}Waits for your next message` };
	return { tone: FINISHED, why: `${about}${wait.turn.reply?.trim().split("\n")[0]?.trim() || "Ended its turn"}` };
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
	const { tone, why } = statusOf(item);
	return (
		<button
			{...activityControl("inbox.open")}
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
				"flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left outline-none group-hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring",
				open && "bg-accent group-hover:bg-accent",
			)}
		>
			<span className="flex min-w-0 flex-1 flex-col gap-1">
				<span className="flex min-w-0 items-center gap-1.5">
					{unread && !open && <span className="sr-only">Unread: </span>}
					<KindMark item={item} />
					{unread && !open && <span aria-hidden className="size-2 shrink-0 rounded-full bg-info" />}
					<span className="min-w-0 flex-1 truncate text-sm font-medium group-focus-within:pr-16 group-hover:pr-16">{titleOf(item)}</span>
				</span>
				<span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
					<Badge size="compact" color={tone?.hue ?? "gray"} emphasis={tone?.strong ? "strong" : "soft"} className="shrink-0">
						{statusLabel(item)}
					</Badge>
					{"pr" in item && item.pr && (
						<span aria-hidden className="inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-border bg-background p-px">
							<img src={`https://avatars.githubusercontent.com/${item.pr.owner}?s=32`} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-full rounded-[2px] object-cover" />
						</span>
					)}
					<span className="shrink-0">{placeOf(item)}</span>
					<span aria-hidden>·</span>
					{item.kind === "pull-request" && <PersonPicture person={item.pr.author} />}
					<span className="min-w-0 flex-1 truncate">{why}</span>
					<Age at={item.since} compact className="shrink-0 text-2xs tabular-nums" />
				</span>
			</span>
		</button>
	);
}

/** What `item` is about: its session's name, its pull request's title, or its program's name, else its record's id. */
function titleOf(item: InboxItem): string {
	switch (item.kind) {
		case "session":
			return hostLabel(item.host);
		case "pull-request":
			return item.pr.title;
		case "program":
			return item.record.app ?? item.record.id;
		default: {
			const unhandled: never = item;
			return unhandled;
		}
	}
}

/** The mark before a row's title: a session's icon, a pull request's state, or a program's status dot, amber while blocked or failed, blue once done. */
function KindMark({ item }: { item: InboxItem }) {
	if (item.kind === "program") {
		const dot = programDotStatus(item.record.state);
		return dot && <StatusDot status={dot} label={programStatusSummary(stateOnly(item.record))} />;
	}
	const [KindIcon, kindTone, kindLabel] = item.kind === "session" ? [PAGE_ICON.sessions, "text-muted-foreground", "Session"] : STATE_ICON[item.pr.state];
	return <KindIcon aria-label={kindLabel} className={cn("size-3.5 shrink-0", kindTone)} />;
}

/** `status` without its message, which the row's line already shows. */
const stateOnly = ({ state, kind }: ProgramStatus): ProgramStatus => (kind ? { state, kind } : { state });
