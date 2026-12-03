/** What the Browser's toolbar and its **Canvas**'s header share: the icon button, each screen size's icon, and how either covers the window. */
import { IconAspectRatio43, IconImac, IconPhone, IconSparklesTwo, IconTablet } from "central-icons";
import type { IconComponent } from "@/lib/icon-context";
import type { ReactNode } from "react";
import type { ControlId } from "../../src/shared/activity";
import type { ScreenSize } from "../../src/shared/desktop-bridge";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";

/** Each **Screen size**'s icon, which the toolbar button shows for the size picked. */
export const SCREEN_ICONS: Record<ScreenSize, IconComponent> = { fit: IconAspectRatio43, mobile: IconPhone, tablet: IconTablet, desktop: IconImac };

/** The sparkles the page marks agent-made things with, as the notification bell's Updates do. */
export const AI_SPARKLES = "text-violet-600 dark:text-violet-400";

/** The sparkles on an icon button's top right corner, for an action on what the agent made. */
function AiBadge() {
	return <IconSparklesTwo className={cn("pointer-events-none absolute -top-1.5 -right-1.5 size-2.5! icon-shapes:fill-current", AI_SPARKLES)} />;
}

/** A toolbar control of the Browser or its Canvas, named by its tooltip. */
export function ToolbarButton({ label, control, disabled, shortcut, pressed, ai, onClick, children }: {
	label: string;
	control: ControlId;
	disabled: boolean;
	shortcut?: readonly string[];
	/** Set for a toggle: whether it is on. */
	pressed?: boolean;
	/** It acts on what the session's agent made, which a sparkles badge marks. */
	ai?: boolean;
	onClick: () => void;
	children: ReactNode;
}) {
	return (
		<Tooltip content={label} shortcut={shortcut} side="bottom" disabled={disabled}>
			<Button {...activityControl(control)} variant="ghost" size="icon-compact" aria-label={label} aria-pressed={pressed} active={pressed} disabled={disabled} onClick={onClick}>
				{children}
				{ai && <AiBadge />}
			</Button>
		</Tooltip>
	);
}

/**
 * Makes what `kept` covers inert: each element of the page beside it or an ancestor that lies under its box, leaving
 * alone what stays in view, such as the title bar, and what draws above it, such as toasts. Returns what undoes it.
 */
export function inertAround(kept: HTMLElement): () => void {
	const box = kept.getBoundingClientRect();
	const covered = (element: HTMLElement): boolean => {
		const rect = element.getBoundingClientRect();
		const overlaps = rect.width > 0 && rect.height > 0 && rect.bottom > box.top && rect.top < box.bottom && rect.right > box.left && rect.left < box.right;
		return overlaps && getComputedStyle(element).position !== "fixed";
	};
	const made: HTMLElement[] = [];
	for (let node: HTMLElement = kept; node.parentElement; node = node.parentElement) {
		for (const sibling of node.parentElement.children) {
			if (sibling === node || !(sibling instanceof HTMLElement) || sibling.inert || !covered(sibling)) continue;
			sibling.inert = true;
			made.push(sibling);
		}
	}
	return () => {
		for (const element of made) element.inert = false;
	};
}
