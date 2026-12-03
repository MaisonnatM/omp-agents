import { type ReactElement, useContext, useState } from "react";
import type { ContextUsage } from "../../src/shared/sessions";
import type { CompactionState, ContextAction } from "../../src/shared/session-controls";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator, MenuSubmenu, MenuSubmenuContent, MenuSubmenuTrigger, MenuSwitchItem } from "@/components/ui/menu";
import { Button } from "@/components/ui/button";
import { type ContextLevel, ContextWindow, formatTokens } from "@/components/ui/context-window";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { ComposerEditor } from "./composer";
import { MenuRowTip } from "./model-picker";
import { Spinner } from "./spinner";

const FILLING = 0.7;
const NEARLY_FULL = 0.9;
const RADIUS = 7;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const levelOf = (used: number): ContextLevel => (used >= NEARLY_FULL ? "full" : used >= FILLING ? "warn" : "ok");
const LEVEL_TEXT: Record<ContextLevel, string> = { full: "text-destructive", warn: "text-warning-foreground", ok: "text-muted-foreground" };
const ringClass = (used: number) => cn("inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring", LEVEL_TEXT[levelOf(used)]);

function Ring({ used, running = false }: { used: number; running?: boolean }) {
	return (
		<>
			{running ? (
				<Spinner className="size-[18px]" />
			) : (
				<svg viewBox="0 0 18 18" className="size-[18px] -rotate-90" aria-hidden="true">
					<circle cx="9" cy="9" r={RADIUS} fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth={2} />
					<circle cx="9" cy="9" r={RADIUS} fill="none" stroke="currentColor" strokeWidth={2} strokeDasharray={CIRCUMFERENCE} strokeDashoffset={CIRCUMFERENCE * (1 - used)} className="transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none" />
				</svg>
			)}
			<span aria-hidden="true">{Math.round(used * 100)}%</span>
		</>
	);
}

const usageLabel = (context: ContextUsage) => `Context ${Math.round(context.tokens / context.window * 100)}% full: ${formatTokens(context.tokens)} of ${formatTokens(context.window)} tokens`;

export function ContextRing({ context }: { context: ContextUsage }) {
	const used = Math.min(context.tokens / context.window, 1);
	return (
		<Tooltip content={usageLabel(context)} delayDuration={QUICK_TOOLTIP_DELAY}>
			<span {...activityControl("composer.context-ring")} role="meter" aria-label="Context used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used * 100)} aria-valuetext={usageLabel(context)} tabIndex={0} className={ringClass(used)}>
				<Ring used={used} />
			</span>
		</Tooltip>
	);
}

/** The context ring's menu; `open` is controlled when given, as the command palette's **Compact context** opens it. */
export function ContextRingMenu({ context, compaction, working, pending, autoPending, onAction, onAutoChange, onFocus, open: controlled, onOpenChange }: {
	context: ContextUsage;
	compaction: CompactionState;
	working: boolean;
	pending: boolean;
	autoPending: boolean;
	onAction: (action: ContextAction) => void;
	onAutoChange: (enabled: boolean) => void;
	onFocus: (command: string) => void;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
}) {
	const composer = useContext(ComposerEditor);
	const [inner, setInner] = useState(false);
	const open = controlled ?? inner;
	const setOpen = (next: boolean): void => {
		if (controlled === undefined) setInner(next);
		onOpenChange?.(next);
	};
	const used = Math.min(context.tokens / context.window, 1);
	const busy = compaction.running !== null;
	const disabled = working || busy || pending;
	const reason = busy ? "Compacting…" : working ? "Wait for the turn to end, or stop it." : pending ? "Changing the context…" : null;
	// A disabled row takes no pointer, so its reason sits on a wrapper; an enabled row needs none.
	const why = (row: ReactElement): ReactElement => (reason === null ? row : <MenuRowTip content={reason}>{row}</MenuRowTip>);
	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<Tooltip content={busy ? "Compacting…" : usageLabel(context)} delayDuration={QUICK_TOOLTIP_DELAY} forceOpen={open ? false : undefined}>
				<DropdownMenuTrigger {...activityControl("composer.context-ring")} render={<Button variant="ghost" size="compact" active={open} className={ringClass(used)} />} aria-label={busy ? "Compacting…" : `${usageLabel(context)}. Context actions`}>
					<span className="inline-flex items-center gap-1.5"><Ring used={used} running={busy} /></span>
				</DropdownMenuTrigger>
			</Tooltip>
			<DropdownMenuContent
				side="top"
				align="end"
				className="w-72"
				finalFocus={() => {
					if (!composer) return undefined;
					composer.current?.focus();
					return document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
				}}
			>
				<ContextWindow tokens={context.tokens} limit={context.window} level={levelOf(used)} autoAt={compaction.thresholdTokens === null ? null : compaction.thresholdTokens / context.window} busy={busy} />
				<MenuSeparator />
				{why(<MenuSubmenu>
					<MenuSubmenuTrigger disabled={disabled} className="w-full">Compact</MenuSubmenuTrigger>
					<MenuSubmenuContent>
						<MenuItem onClick={() => onAction({ kind: "compact", mode: null })}>Summarize</MenuItem>
						<MenuItem onClick={() => onAction({ kind: "compact", mode: "soft" })}>Summarize locally</MenuItem>
						<MenuItem onClick={() => onAction({ kind: "compact", mode: "remote" })}>Server compaction</MenuItem>
						<MenuItem onClick={() => onAction({ kind: "compact", mode: "snapcompact" })}>Snapshot to images</MenuItem>
						<MenuSeparator />
						<MenuItem onClick={() => onFocus("/compact ")}>With focus…</MenuItem>
					</MenuSubmenuContent>
				</MenuSubmenu>)}
				{why(<MenuSubmenu>
					<MenuSubmenuTrigger disabled={disabled} className="w-full">Shake out</MenuSubmenuTrigger>
					<MenuSubmenuContent>
						<MenuItem onClick={() => onAction({ kind: "shake", mode: "elide" })}>Tool results and large blocks</MenuItem>
						<MenuItem onClick={() => onAction({ kind: "shake", mode: "images" })}>Images</MenuItem>
						<MenuItem onClick={() => onAction({ kind: "shake", mode: "thinking" })}>Thinking</MenuItem>
					</MenuSubmenuContent>
				</MenuSubmenu>)}
				{why(<MenuSubmenu>
					<MenuSubmenuTrigger disabled={disabled} className="w-full">Hand off</MenuSubmenuTrigger>
					<MenuSubmenuContent>
						<MenuItem onClick={() => onAction({ kind: "handoff" })}>Hand off</MenuItem>
						<MenuItem onClick={() => onFocus("/handoff ")}>With focus…</MenuItem>
					</MenuSubmenuContent>
				</MenuSubmenu>)}
				<MenuSeparator />
				<MenuRowTip content="Applies to this session only. New sessions use your omp compaction settings.">
					<MenuSwitchItem checked={compaction.auto} disabled={autoPending} onCheckedChange={onAutoChange} className="w-full">Auto-compact</MenuSwitchItem>
				</MenuRowTip>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
