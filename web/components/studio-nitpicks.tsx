/**
 * `NitpicksPanel`: the Studio's **Nitpicks** tab, the review of the take the stage shows. Each nitpick shows its title,
 * why, and status, with **Preview** to see the take without and with it on the stage, **Accept** to apply its patch to
 * the take, **Dismiss**, and **Undo**; **Accept all** and **Undo all** act on every one they can.
 */
import { IconArrowUndoUp, IconBubbleText, IconCheckmark1, IconEyeOpen } from "central-icons";
import type { StudioFrame } from "../../src/shared/studio";
import type { StudioNitpickView } from "../../src/shared/studio-nitpicks";
import { Badge, type BadgeColor } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TabItem, Tabs, TabsList } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { acceptAllIds, type NitpickStatus, nitpickStatus, undoAllIds } from "../studio-nitpicks-model";
import { itemName, ORIGINAL } from "../studio-model";
import { useAction } from "../use-action";
import type { Nitpicks } from "../use-nitpicks";
import { Skeleton } from "./ui/skeleton";

/** The nitpick the stage previews, and which side of it. */
export interface NitpickPreview {
	id: number;
	side: "before" | "after";
}

const BADGES: Record<Exclude<NitpickStatus, "open">, { label: string; color: BadgeColor; tooltip: string }> = {
	accepted: { label: "Accepted", color: "green", tooltip: "Its fix is in the take" },
	dismissed: { label: "Dismissed", color: "gray", tooltip: "Left as it is" },
	outdated: { label: "Outdated", color: "amber", tooltip: "The take changed since the review, so its fix no longer applies" },
};

/** A centered note with an optional action, for the tab's empty and waiting states. */
function Note({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
	return (
		<div className="flex flex-col items-start gap-3 p-3 text-xs text-muted-foreground">
			{children}
			{action}
		</div>
	);
}

function NitpickRow({ nitpick, preview, onPreview, onDecide, busy }: {
	nitpick: StudioNitpickView;
	preview: NitpickPreview | null;
	onPreview: (preview: NitpickPreview | null) => void;
	onDecide: (action: "accept" | "undo" | "dismiss" | "restore") => void;
	busy: boolean;
}) {
	const status = nitpickStatus(nitpick);
	const badge = status === "open" ? null : BADGES[status];
	const previewing = preview?.id === nitpick.id;
	return (
		<li className={cn("flex flex-col gap-1.5 rounded-lg border border-border p-2.5", previewing && "border-foreground/40 bg-muted/50")}>
			<div className="flex items-start gap-2">
				<span className={cn("min-w-0 flex-1 text-sm font-medium", status === "dismissed" && "text-muted-foreground line-through")}>{nitpick.title}</span>
				{badge && (
					<Badge size="compact" color={badge.color} title={badge.tooltip} className="shrink-0">
						{badge.label}
					</Badge>
				)}
			</div>
			<p className="text-xs text-muted-foreground">{nitpick.why}</p>
			<div className="flex min-h-7 items-center gap-1">
				{nitpick.applies && status !== "dismissed" && (
					<Button
						{...activityControl("studio.nitpick.preview")}
						variant="ghost-muted"
						size="compact"
						leadingIcon={IconEyeOpen}
						aria-pressed={previewing}
						active={previewing}
						onClick={() => onPreview(previewing ? null : { id: nitpick.id, side: "after" })}
					>
						Preview
					</Button>
				)}
				<span className="flex-1" />
				{(status === "open" || status === "outdated") && (
					<Button {...activityControl("studio.nitpick.dismiss")} variant="ghost" size="compact" disabled={busy} onClick={() => onDecide("dismiss")}>
						Dismiss
					</Button>
				)}
				{status === "open" && (
					<Button {...activityControl("studio.nitpick.accept")} variant="outline" size="compact" leadingIcon={IconCheckmark1} disabled={busy} onClick={() => onDecide("accept")}>
						Accept
					</Button>
				)}
				{status === "accepted" && (
					<Button
						{...activityControl("studio.nitpick.undo")}
						variant="ghost"
						size="compact"
						leadingIcon={IconArrowUndoUp}
						disabled={busy || !nitpick.applies}
						title={nitpick.applies ? undefined : "The take changed since, so this fix can no longer be taken out"}
						onClick={() => onDecide("undo")}
					>
						Undo
					</Button>
				)}
				{status === "dismissed" && (
					<Button {...activityControl("studio.nitpick.restore")} variant="ghost" size="compact" disabled={busy} onClick={() => onDecide("restore")}>
						Restore
					</Button>
				)}
			</div>
			{previewing && preview && (
				<Tabs size="compact" value={preview.side} onValueChange={side => onPreview({ id: nitpick.id, side: side as NitpickPreview["side"] })}>
					<TabsList aria-label="Show the take">
						<TabItem value="before" label="Before" />
						<TabItem value="after" label="After" />
					</TabsList>
				</Tabs>
			)}
		</li>
	);
}

/** The Nitpicks tab for item `item` of `frame`; `onNitpick` asks the session for a review of it. */
export function NitpicksPanel({ frame, item, nitpicks, preview, onPreview, onNitpick }: {
	frame: StudioFrame;
	item: string;
	nitpicks: Nitpicks;
	preview: NitpickPreview | null;
	onPreview: (preview: NitpickPreview | null) => void;
	onNitpick: () => void;
}) {
	const decide = useAction(async (action: "accept" | "undo" | "dismiss" | "restore", ids: number[]) => {
		await nitpicks.decide(action, ids);
		if (preview && ids.includes(preview.id)) onPreview(null);
	}, "Could not change the take");
	const name = itemName(frame, item);
	const nitpickButton = (label: string) => (
		<Button {...activityControl("studio.nitpick")} variant="outline" size="compact" leadingIcon={IconBubbleText} onClick={onNitpick}>
			{label}
		</Button>
	);

	if (item === ORIGINAL) return <Note>Nitpicks review a take. Pick one in the filmstrip, then ask for a review.</Note>;
	if (nitpicks.coming) {
		return (
			<Note>
				<p>The session is reviewing {name}…</p>
				<div className="flex w-full flex-col gap-2" aria-hidden>
					{[0, 1, 2].map(row => (
						<div key={row} className="flex flex-col gap-1.5 rounded-lg border border-border p-2.5">
							<Skeleton width="55%" />
							<Skeleton width="85%" />
						</div>
					))}
				</div>
			</Note>
		);
	}
	if (nitpicks.error) return <Note action={nitpickButton("Review again")}><p>Could not read the review: {nitpicks.error}</p></Note>;
	const { review } = nitpicks;
	if (review === undefined) return null;
	if (review === null) return <Note action={nitpickButton("Nitpick")}><p>Ask the session to review {name}. Each nitpick comes with a fix you can preview on the stage and accept into the take.</p></Note>;
	if (review.nitpicks.length === 0) return <Note action={nitpickButton("Review again")}><p>The session found nothing to fix in {name}.</p></Note>;

	const toAccept = acceptAllIds(review);
	const toUndo = undoAllIds(review);
	const accepted = review.nitpicks.filter(nitpick => nitpick.decision === "accepted").length;
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="flex shrink-0 items-center gap-1 border-b border-border px-3 py-2">
				<span className="min-w-0 flex-1 truncate text-xs text-muted-foreground tabular-nums">
					{toAccept.length} open · {accepted} accepted
				</span>
				<Button {...activityControl("studio.nitpick.undo-all")} variant="ghost" size="compact" disabled={decide.pending || toUndo.length === 0} onClick={() => decide.run("undo", toUndo)}>
					Undo all
				</Button>
				<Button {...activityControl("studio.nitpick.accept-all")} variant="outline" size="compact" disabled={decide.pending || toAccept.length === 0} onClick={() => decide.run("accept", toAccept)}>
					Accept all
				</Button>
			</div>
			<ol aria-label={`Nitpicks on ${name}`} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
				{review.nitpicks.map(nitpick => (
					<NitpickRow key={nitpick.id} nitpick={nitpick} preview={preview} onPreview={onPreview} onDecide={action => decide.run(action, [nitpick.id])} busy={decide.pending} />
				))}
			</ol>
			<div className="shrink-0 border-t border-border p-3">{nitpickButton("Review again")}</div>
		</div>
	);
}
