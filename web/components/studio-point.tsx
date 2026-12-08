/**
 * **Point** in a **Studio** take: `useTakePoint` drives the Canvas's element picking that the server adds to the take's
 * page (`web/take-guest.ts`), and `PointedElement` names the element picked above the prompt box.
 */
import { IconCrossMedium, IconCursorClick } from "central-icons";
import { useEffect, useRef } from "react";
import { STUDIO_POINT_CHANNEL, type TakeElement, type TakePointCommand, takePointEvent } from "../../src/shared/studio";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { activityControl } from "../activity";
import { elementName } from "../studio-point";
import { useThemeValue } from "../theme";

/** The outlines' color in a take, the Canvas's accent. */
const POINT_ACCENT = "--aui-info";

/** What the stage's take does for **Point**: whether a press picks, the element to keep outlined, and what it hands back. */
export interface TakePoint {
	on: boolean;
	selector: string | null;
	onPick: (element: TakeElement) => void;
	onEscape: () => void;
}

/** Tells the take's page in `frame` what `point` says, again on each load, and hands back what that page picks. */
export function useTakePoint(frame: HTMLIFrameElement | null, point: TakePoint): void {
	const color = useThemeValue(POINT_ACCENT);
	const handlers = useRef(point);
	handlers.current = point;
	const { on, selector } = point;
	useEffect(() => {
		if (!frame) return;
		const command: TakePointCommand = { on, color, selector };
		const send = (): void => frame.contentWindow?.postMessage({ [STUDIO_POINT_CHANNEL]: command }, "*");
		send();
		frame.addEventListener("load", send);
		return () => frame.removeEventListener("load", send);
	}, [frame, on, color, selector]);
	useEffect(() => {
		if (!frame) return;
		const onMessage = (event: MessageEvent): void => {
			if (event.source !== frame.contentWindow) return;
			const message = takePointEvent(event.data);
			if (message?.kind === "picked") handlers.current.onPick(message.element);
			else if (message?.kind === "escape") handlers.current.onEscape();
		};
		window.addEventListener("message", onMessage);
		return () => window.removeEventListener("message", onMessage);
	}, [frame]);
}

/** The element a change goes to, with a button that drops it so the change goes to the whole take. */
export function PointedElement({ element, onClear }: { element: TakeElement; onClear: () => void }) {
	return (
		<div className="flex min-w-0 items-center gap-1.5 rounded-md border border-border bg-muted/50 py-0.5 pr-0.5 pl-2 text-xs">
			<IconCursorClick aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
			<Tooltip content={element.selector} side="top">
				<span className="min-w-0 flex-1 truncate font-mono">{elementName(element)}</span>
			</Tooltip>
			<Button {...activityControl("studio.point-clear")} variant="ghost" size="icon-xs" aria-label="Change the whole take" onClick={onClear}>
				<IconCrossMedium />
			</Button>
		</div>
	);
}
