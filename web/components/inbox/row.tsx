/** A row of the Inbox list: what waits on you, how long it has, and why. */
import { IconConsole, IconMoon } from "central-icons";
import type { MoveId } from "../../../src/shared/moves";
import { Badge } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/tooltip";
import { activityControl } from "../../activity";
import { cn } from "@/lib/utils";
import { type InboxItem, placeOf, statusLabel } from "../../inbox-model";
import { age, hostLabel, pastLabel } from "../../labels";
import { PAGE_ICON } from "../../page-icons";
import { plainLine } from "../../plain-line";
import { reason } from "../../pull-requests-model";
import { Age } from "../age";
import { PersonPicture, STATE_ICON } from "../pull-requests/avatars";
import { programStatusSummary } from "../terminal/program-status";

/** A status word's badge: its hue, one per kind so the list reads at a glance, and `strong` for the urgent ones. */
interface Tone {
	hue: string;
	strong?: boolean;
}

const ASKS: Tone = { hue: "var(--warning)", strong: true };
const WAITING: Tone = { hue: "var(--aui-cyan)" };
const FINISHED: Tone = { hue: "var(--aui-teal)" };
const PROGRAM_TONE: Record<"blocked" | "error" | "done", Tone> = { blocked: ASKS, error: { hue: "var(--destructive)", strong: true }, done: FINISHED };

/** The moves an Inbox row can show, each in the hue of its badge on the Pull requests page. */
const MOVE_TONE: Partial<Record<MoveId, Tone>> = {
	review: { hue: "var(--info)" },
	merge: { hue: "var(--success)" },
	"fix-ci": { hue: "var(--destructive)", strong: true },
	rebase: { hue: "var(--warning)" },
	reply: { hue: "var(--warning)" },
	answer: { hue: "var(--chart-4)" },
};

/** What `item` waits on: the badge tone its status word takes, and why, in a few words. */
function statusOf(item: InboxItem): { tone?: Tone; why: string } {
	if (item.kind === "pull-request") return { tone: MOVE_TONE[item.move], why: reason(item.pr, item.move) };
	if (item.kind === "program") return { tone: PROGRAM_TONE[item.record.state], why: item.record.msg?.split("\n")[0]?.trim() || programStatusSummary(item.record) };
	if (item.kind === "past") return { tone: ASKS, why: plainLine(item.session.request.text) };
	const { wait, pr } = item;
	const about = pr ? `#${pr.number} · ` : "";
	if (wait.kind === "ask") return { tone: ASKS, why: `${about}${plainLine(wait.request.title)}` };
	if (wait.kind === "input") return { tone: WAITING, why: `${about}Waits for your next message` };
	return { tone: FINISHED, why: `${about}${plainLine(wait.turn.reply ?? "") || "Ended its turn"}` };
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
					<span className={cn("min-w-0 flex-1 truncate text-sm group-focus-within:pr-10 group-hover:pr-10", unread || open ? "font-medium" : "text-foreground/80")}>{titleOf(item)}</span>
					<Age at={item.since} compact className="shrink-0 text-2xs tabular-nums text-muted-foreground group-focus-within:invisible group-hover:invisible" />
				</span>
				<span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
					<Badge size="compact" color={tone?.hue ?? "gray"} emphasis={tone?.strong ? "strong" : "soft"} className="shrink-0">
						{statusLabel(item)}
					</Badge>
					{item.kind === "pull-request" && <PersonPicture person={item.pr.author} />}
					<span className="min-w-0 flex-1 truncate">{why}</span>
					{item.kind === "session" && item.host.machine?.lastSeenAt && (
						<Badge size="compact" color="amber" className="shrink-0" aria-label={`offline, last seen ${age(Date.parse(item.host.machine.lastSeenAt))} ago`}>
							Offline {age(Date.parse(item.host.machine.lastSeenAt), { compact: true })}
						</Badge>
					)}
					{"pr" in item && item.pr && (
						<span aria-hidden className="inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-border bg-background p-px">
							<img src={`https://avatars.githubusercontent.com/${item.pr.owner}?s=32`} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-full rounded-[2px] object-cover" />
						</span>
					)}
					<Tooltip content={placeOf(item)}>
						<span className="max-w-28 shrink-0 truncate">{placeOf(item)}</span>
					</Tooltip>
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
		case "past":
			return pastLabel(item.session);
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

/** The icon before a row's title, which names what the item is; its status shows on the badge alone. */
function KindMark({ item }: { item: InboxItem }) {
	const [KindIcon, kindTone, kindLabel] =
		item.kind === "session" ? [PAGE_ICON.sessions, "text-muted-foreground", "Session"] : item.kind === "past" ? [IconMoon, "text-muted-foreground", "Stopped session"] : item.kind === "program" ? [IconConsole, "text-muted-foreground", "Program"] : STATE_ICON[item.pr.state];
	return <KindIcon aria-label={kindLabel} className={cn("size-3.5 shrink-0", kindTone)} />;
}
