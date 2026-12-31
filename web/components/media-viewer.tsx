/** `ImageViewer`, one image of a list shown large, which the Overview tab's Images section, the transcript's tool images, the thumbnails under agent text, and a pull request's Markdown images open. */
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { IconChevronLeftSmall, IconChevronRightSmall, IconCrossMedium, IconSquareArrowTopRight } from "central-icons";
import { createContext, type ReactNode, useContext, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { activityControl } from "../activity";
import { mediaSrc } from "../api";
import { useZoom, ZoomControls, ZoomPane, zoomKey } from "./zoom-pane";

/** The question the session around the viewer waits on, as the card that answers it, which the viewer shows under the image; `null`, the default, shows none. */
export const ViewerQuestion = createContext<ReactNode>(null);

interface ImageViewerProps {
	src: string;
	/** What the image shows, as one line: the dialog's title and the image's alt text. */
	caption: string;
	/** The shown image's place in the list, from 0, and the list's length. */
	index: number;
	count: number;
	/** Said after `N of M`, such as when the image was taken. */
	detail?: string;
	/** Header buttons before open-in-new-tab and Close. */
	actions?: ReactNode;
	/** The labels of the buttons to the image before (← key) and after (→ key) it in the list. */
	previousLabel: string;
	nextLabel: string;
	/** Show the image at `index`, always within the list. */
	onIndex: (index: number) => void;
	onClose: () => void;
}

/** One image large, with its caption, its place in a list, buttons and ←/→ to the images before and after it, zoom, and the session's open {@link ViewerQuestion}. */
export function ImageViewer({ src, caption, index, count, detail, actions, previousLabel, nextLabel, onIndex, onClose }: ImageViewerProps) {
	const zoom = useZoom(src);
	const question = useContext(ViewerQuestion);
	const questionRef = useRef<HTMLDivElement>(null);
	const imageRef = useRef<HTMLDivElement>(null);
	// Answering removes the row or field that had focus; back on the dialog, ←/→ step the images again.
	const keepFocus = (): void => {
		if (document.activeElement === document.body) imageRef.current?.closest<HTMLElement>("[role=dialog]")?.focus();
	};
	const asked = question !== null;
	useEffect(() => {
		if (!asked) keepFocus();
	}, [asked]);
	const step = (by: 1 | -1): void => {
		const next = index + by;
		if (next >= 0 && next < count) onIndex(next);
	};
	return (
		<Dialog open onOpenChange={next => !next && onClose()}>
			<DialogBackdrop />
			<DialogContent
				// The dialog itself takes focus, so no header tooltip opens and one Esc closes it.
				initialFocus="content"
				className="fixed top-1/2 left-1/2 z-50 flex h-[calc(100dvh-2rem)] w-[min(72rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden"
				onKeyDown={event => {
					// A key pressed in the question answers it; it never moves the image.
					if (questionRef.current?.contains(event.target as Node)) return;
					// Zoomed in, the arrow keys pan the image instead of stepping to the next one.
					if (zoomKey(zoom, event) || zoom.level > 1 || event.altKey || event.metaKey || event.ctrlKey) return;
					const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : null;
					if (by === null) return;
					event.preventDefault();
					step(by);
				}}
			>
				<div className="flex items-start justify-between gap-4">
					<div className="min-w-0 space-y-0.5">
						<Tooltip content={caption} side="bottom">
							<DialogTitle className="truncate text-sm font-medium">
								{caption}
							</DialogTitle>
						</Tooltip>
						<DialogDescription className="text-xs text-muted-foreground">
							{index + 1} of {count}
							{detail && ` · ${detail}`}
						</DialogDescription>
					</div>
					<div className="flex shrink-0 items-center gap-1">
						<ZoomControls zoom={zoom} />
						{actions}
						<Tooltip content="Open the image in a new tab">
							<Button {...activityControl("media-viewer.new-tab")} variant="ghost" size="icon-compact" aria-label="Open the image in a new tab" render={<a href={mediaSrc(src)} target="_blank" rel="noopener noreferrer" />}>
								<IconSquareArrowTopRight />
							</Button>
						</Tooltip>
						<Tooltip content="Close" shortcut={["Esc"]}>
							<DialogClose render={<Button variant="ghost" size="icon-compact" aria-label="Close" />}>
								<IconCrossMedium />
							</DialogClose>
						</Tooltip>
					</div>
				</div>
				<div ref={imageRef} className="flex min-h-0 flex-1 items-center gap-2">
					<Tooltip content={previousLabel} shortcut={["←"]} disabled={index === 0}>
						<Button {...activityControl("media-viewer.step")} variant="ghost" size="icon-compact" aria-label={previousLabel} disabled={index === 0} onClick={() => step(-1)}>
							<IconChevronLeftSmall />
						</Button>
					</Tooltip>
					<ZoomPane zoom={zoom} className="self-stretch">
						<img src={mediaSrc(src)} alt={caption} draggable={false} className="max-h-full max-w-full object-contain" />
					</ZoomPane>
					<Tooltip content={nextLabel} shortcut={["→"]} disabled={index === count - 1}>
						<Button {...activityControl("media-viewer.step")} variant="ghost" size="icon-compact" aria-label={nextLabel} disabled={index === count - 1} onClick={() => step(1)}>
							<IconChevronRightSmall />
						</Button>
					</Tooltip>
				</div>
				{question && (
					// At most two fifths of the viewer, so the image stays the larger part; a longer question scrolls here, fading where more is hidden.
					<div
						ref={questionRef}
						className="scroll-fade mx-auto max-h-2/5 w-full max-w-3xl shrink-0 overflow-y-auto *:mb-0"
						onClick={() => requestAnimationFrame(keepFocus)}
						onKeyDown={() => requestAnimationFrame(keepFocus)}
					>
						{question}
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}
