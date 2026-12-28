/** Scheduled sends: their schedule menu, the composer's list of a session's scheduled messages, and the context that holds and adds them. */
import { IconChevronDownSmall, IconClockAlert, IconCrossMedium, IconPencil, IconSend } from "central-icons";
import { createContext, useContext, useState } from "react";
import { promptLabel } from "../../src/shared/prompt-files";
import { CONTINUE_PROMPT, type ScheduledChange, type ScheduledSend, type ScheduledTarget } from "../../src/shared/scheduled";
import { DASHBOARD_PROMPT_PREFIX } from "../../src/shared/transcript";
import { opensWithShortcut } from "./composer";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuGroupLabel, MenuItem } from "@/components/ui/menu";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import type { IconComponent } from "@/lib/icon-context";
import { cn } from "@/lib/utils";
import { whenWords } from "../routines-model";
import { dateTimeInputValue, resetChoices, type ScheduleWhen, tomorrowMorning } from "../scheduled-model";
import { type Action, useAction } from "../use-action";
import { useMinute } from "../use-minute";
import { useDashboardActions } from "./dashboard-context";
import { Plans } from "./plan-usage";

const HOUR = 3_600_000;

/** Every scheduled send, as the server last sent them. */
export const ScheduledSends = createContext<readonly ScheduledSend[]>([]);

/** Adds a send that delivers `target` at `when`; resolves once the server saved it. */
export function useScheduleSend(): (target: ScheduledTarget, when: ScheduleWhen) => Promise<void> {
	const { request } = useDashboardActions();
	return (target, when) => request({ t: "schedule", change: { op: "add", send: { id: crypto.randomUUID(), ...when, target } } });
}

function useScheduledChange(failureTitle: string) {
	const { request } = useDashboardActions();
	return useAction((change: ScheduledChange) => request({ t: "schedule", change }), failureTitle);
}

/**
 * **Edit**: takes send `id` off the schedule, and only once the server confirms it hands `text` to `restore`.
 * The server refuses a send under way or gone, which then stays as it is while the refusal toasts.
 */
function useScheduledEdit(restore: (text: string) => void): Action<[id: string, text: string]> {
	const { request } = useDashboardActions();
	return useAction(async (id: string, text: string) => {
		await request({ t: "schedule", change: { op: "take", id } });
		restore(text);
	}, "Could not edit the scheduled message");
}

interface ScheduleButtonProps {
	/** The composer's text; while blank the button stays, disabled, and a `!` or `$` command disables it too. */
	draft: string;
	/** How many files the draft carries; a send keeps text only. */
	files: number;
	/** The composer takes no message now, or the server is gone. */
	disabled: boolean;
	pending: boolean;
	onSchedule: (when: ScheduleWhen) => void;
	/** `chevron` sits beside a send button as its "more" menu; `clock` stands alone in an action row. */
	trigger: ScheduleTrigger;
	/** Controlled when given, as the command palette's **Send later** opens it. */
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
}

export type ScheduleTrigger = "clock" | "chevron";

const TRIGGERS: Record<ScheduleTrigger, IconComponent> = { clock: IconClockAlert, chevron: IconChevronDownSmall };

/** Why the draft cannot wait for later, or `null` when it can: a blank draft, attached files, or a `!` or `$` command, which omp runs only from the composer's own path. */
export function scheduleBlocked(draft: string, files: number): string | null {
	if (draft.trim() === "") return "Type a message to send later";
	if (files > 0) return "Attached files cannot wait for later";
	return opensWithShortcut(draft) ? "A ! or $ command cannot wait for later" : null;
}

/** Send later: when a plan window resets, once the computer is calm and plugged in, in an hour, tomorrow morning, or at a time picked by hand. It always holds its place in the action row, disabled with the reason while the draft cannot wait. */
export function ScheduleButton({ draft, files, disabled, pending, onSchedule, trigger, open: controlled, onOpenChange }: ScheduleButtonProps) {
	const Icon = TRIGGERS[trigger];
	const [inner, setInner] = useState(false);
	const blocked = pending ? null : scheduleBlocked(draft, files);
	const open = (controlled ?? inner) && blocked === null && !disabled;
	const setOpen = (next: boolean): void => {
		if (controlled === undefined) setInner(next);
		onOpenChange?.(next);
	};
	const plans = useContext(Plans);
	const now = useMinute();
	const choices: { label: string; when: ScheduleWhen }[] = [
		...resetChoices(plans, now).map(when => ({ label: `When ${when.reset} resets`, when })),
		{ label: "When calm and plugged in", when: { at: now, reset: null, calm: true } },
		{ label: "In 1 hour", when: { at: now + HOUR, reset: null } },
		{ label: "Tomorrow morning", when: { at: tomorrowMorning(now), reset: null } },
	];
	const pick = (when: ScheduleWhen): void => {
		setOpen(false);
		onSchedule(when);
	};
	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<Tooltip content={blocked ?? "Send later"} side="top" delayDuration={QUICK_TOOLTIP_DELAY} forceOpen={open ? false : undefined} disabled={disabled || blocked !== null}>
				<DropdownMenuTrigger
					render={
						<Button variant="ghost" size="icon-sm" aria-label="Send later" disabled={disabled || blocked !== null} loading={pending} active={open}>
							<Icon aria-hidden="true" />
						</Button>
					}
				/>
			</Tooltip>
			<DropdownMenuContent align="end" side="top" className="w-72">
				<MenuGroup>
					<MenuGroupLabel>Send later</MenuGroupLabel>
					{choices.map(({ label, when }) => (
						<MenuItem key={label} onClick={() => pick(when)} className="items-baseline">
							<span className="min-w-0 flex-1 truncate">{label}</span>
							{!when.calm && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{whenWords(when.at, now)}</span>}
						</MenuItem>
					))}
				</MenuGroup>
				<form
					onSubmit={event => {
						event.preventDefault();
						// React bubbles events through the menu's portal, so a form around the composer would submit too.
						event.stopPropagation();
						const value = new FormData(event.currentTarget).get("at");
						const at = typeof value === "string" ? new Date(value).getTime() : Number.NaN;
						if (at > Date.now()) pick({ at, reset: null });
					}}
					// The menu's arrows and type-ahead would take the time field's keys; Escape still closes the menu.
					onKeyDown={event => {
						if (event.key !== "Escape") event.stopPropagation();
					}}
					className="mt-1 flex items-center gap-1.5 border-t border-border px-1 pt-2 pb-1"
				>
					<input
						type="datetime-local"
						name="at"
						aria-label="Send at"
						required
						min={dateTimeInputValue(now)}
						defaultValue={dateTimeInputValue(now + HOUR)}
						className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs"
					/>
					<Button type="submit" variant="secondary" size="compact">
						Schedule
					</Button>
				</form>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/**
 * `Anthropic 5h reset · Today at 14:32`, or the time alone for one picked by hand. A continue says so:
 * `Continues when Anthropic 5h resets · Today at 14:32`, or, when its provider named no reset, that it tries at a guessed time;
 * a retry says what it retries after: `Retries after a connection error to Anthropic · Today at 14:32`.
 * One for a calm computer says what it waits for, since it has no time.
 */
export function whenLabel(send: ScheduledSend, now: number): string {
	if (send.calm) return "Waits until this computer is calm and plugged in";
	const when = whenWords(send.at, now);
	if (send.target.kind === "continue") {
		if (send.target.cause === "transient") return `Retries after a connection error to ${send.target.provider} · ${when}`;
		return send.reset ? `Continues when ${send.reset} resets · ${when}` : `Continues · ${when} · ${send.target.provider} did not say when its limit resets`;
	}
	return send.reset ? `${send.reset} reset · ${when}` : when;
}

/** The text a send delivers: its message, a continue's prompt, or a new session's first message. */
function sentText(target: ScheduledTarget): string {
	switch (target.kind) {
		case "message":
			return target.text.startsWith(DASHBOARD_PROMPT_PREFIX) ? target.text.slice(DASHBOARD_PROMPT_PREFIX.length).trimStart() : target.text;
		case "continue":
			return CONTINUE_PROMPT;
		case "start":
			return target.request.prompt;
		default: {
			const unhandled: never = target;
			return unhandled;
		}
	}
}

/** What a send's row says of its state, `null` while it waits. */
function stateLabel(send: ScheduledSend): string | null {
	switch (send.state.phase) {
		case "waiting":
			return null;
		case "sending":
			return "Sending…";
		case "failed":
			return `Not sent: ${send.state.error}`;
	}
}

interface ScheduledRowProps {
	send: ScheduledSend;
	text: string;
	now: number;
	/** An **Edit** in this composer waits on the server. */
	editing: boolean;
	onEdit: () => void;
}

function ScheduledRow({ send, text, now, editing, onEdit }: ScheduledRowProps) {
	const change = useScheduledChange("Could not change the scheduled message");
	const label = promptLabel(text);
	const failed = send.state.phase === "failed";
	const busy = send.state.phase === "sending" || change.pending || editing;
	const actions = [
		{ name: failed ? "Try again" : "Send now", icon: <IconSend aria-hidden="true" />, run: () => change.run({ op: "send-now", id: send.id }) },
		{ name: "Edit", icon: <IconPencil aria-hidden="true" />, run: onEdit },
		{ name: failed ? "Dismiss" : "Cancel", icon: <IconCrossMedium aria-hidden="true" />, run: () => change.run({ op: "remove", id: send.id }) },
	];
	return (
		<li className="flex items-center gap-2 rounded-lg bg-muted px-2.5 py-1 text-[13px]">
			<IconClockAlert aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
			<span className="min-w-0 flex-1">
				<span className="block truncate">{label}</span>
				<span className={cn("block truncate text-xs", failed ? "text-destructive" : "text-muted-foreground")}>{stateLabel(send) ?? whenLabel(send, now)}</span>
			</span>
			{actions.map(({ name, icon, run }) => (
				<Tooltip key={name} content={name} side="top">
					<Button variant="ghost" size="icon-sm" aria-label={`${name}: ${label}`} disabled={busy} onClick={run}>
						{icon}
					</Button>
				</Tooltip>
			))}
		</li>
	);
}

/** The messages scheduled for session `sessionId`, above its composer; `onEdit` gets the text of one **Edit** took off the schedule. */
export function ScheduledMessages({ sessionId, onEdit }: { sessionId: string | null; onEdit: (text: string) => void }) {
	const sends = useContext(ScheduledSends).flatMap(send => (send.target.kind !== "start" && send.target.sessionId === sessionId ? [{ send, text: sentText(send.target) }] : []));
	const now = useMinute();
	// Held here rather than in a row: a send that goes during the take leaves its row, and the refusal still has to toast.
	const edit = useScheduledEdit(onEdit);
	if (sends.length === 0) return null;
	return (
		<ul aria-label="Scheduled messages" data-im-queue className="flex flex-col gap-1 pb-1">
			{sends.map(({ send, text }) => (
				<ScheduledRow key={send.id} send={send} text={text} now={now} editing={edit.pending} onEdit={() => edit.run(send.id, text)} />
			))}
		</ul>
	);
}
