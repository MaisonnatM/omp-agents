/**
 * `StudioFrames`: the **Studio**'s list of frames, newest first, each a card showing its capture, name, and takes. A
 * card's menu renames the frame, in a field on the card where Enter or leaving it saves and Escape cancels, or deletes it.
 */
import { IconDotGrid1x3Horizontal, IconPencil, IconTrashCan } from "central-icons";
import { useRef, useState } from "react";
import type { StudioFrame } from "../../src/shared/studio";
import { STUDIO_FRAME_NAME_MAX } from "../../src/shared/studio";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { mediaSrc } from "../api";
import { frameName, renamedTo } from "../studio-model";
import { studioMediaUrl } from "../use-studio";
import { Age } from "./age";

/** The field a frame's name is typed into; Enter or a blur saves, Escape cancels. */
function NameField({ frame, onRename, onClose }: { frame: StudioFrame; onRename: (name: string) => void; onClose: () => void }) {
	const [draft, setDraft] = useState(frameName(frame));
	// Set as the field closes, before React removes it, so the blur its removal may fire saves nothing.
	const closing = useRef(false);
	const close = (): void => {
		closing.current = true;
		onClose();
	};
	const save = (): void => {
		const name = renamedTo(frame, draft);
		close();
		if (name) onRename(name);
	};
	return (
		<input
			{...activityControl("studio.frame-name")}
			autoFocus
			aria-label="Frame name"
			value={draft}
			maxLength={STUDIO_FRAME_NAME_MAX}
			onFocus={event => event.currentTarget.select()}
			onChange={event => setDraft(event.target.value)}
			onBlur={() => {
				if (!closing.current) save();
			}}
			onKeyDown={event => {
				if (event.key !== "Enter" && event.key !== "Escape") return;
				event.preventDefault();
				event.stopPropagation();
				if (event.key === "Enter") save();
				else close();
			}}
			className="h-6 w-full min-w-0 rounded-md border border-input bg-background px-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
		/>
	);
}

/** Frame `frame`'s menu: Rename and Delete. */
function FrameMenu({ frame, onRename, onDelete }: { frame: StudioFrame; onRename: () => void; onDelete: () => void }) {
	const [open, setOpen] = useState(false);
	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<DropdownMenuTrigger
				{...activityControl("studio.frame-menu")}
				render={
					<Button
						variant="ghost"
						size="icon-xs"
						aria-label={`More for ${frameName(frame)}`}
						active={open}
						className={cn("absolute top-2.5 right-2.5 bg-background/90 shadow-sm ring-1 ring-border backdrop-blur-sm", !open && "opacity-0 group-hover/frame:opacity-100 focus-visible:opacity-100")}
					/>
				}
			>
				<IconDotGrid1x3Horizontal />
			</DropdownMenuTrigger>
			<DropdownMenuContent side="bottom" align="end">
				<MenuItem {...activityControl("studio.frame-rename")} onClick={onRename}>
					<IconPencil />
					Rename
				</MenuItem>
				<MenuSeparator />
				<MenuItem {...activityControl("studio.frame-delete")} variant="destructive" onClick={onDelete}>
					<IconTrashCan />
					Delete
				</MenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** The Studio's frames; `selected` is the one shown. */
export function StudioFrames({ sessionId, frames, selected, onSelect, onRename, onDelete }: {
	sessionId: string;
	frames: readonly StudioFrame[];
	selected: string | null;
	onSelect: (id: string) => void;
	onRename: (frame: StudioFrame, name: string) => void;
	onDelete: (frame: StudioFrame) => void;
}) {
	const [renaming, setRenaming] = useState<string | null>(null);
	return (
		<nav aria-label="Frames" className="flex w-56 shrink-0 flex-col gap-1 overflow-y-auto border-r border-border p-2">
			{frames.map(each => {
				const current = each.id === selected;
				const name = frameName(each);
				const capture = (
					<img
						src={mediaSrc(studioMediaUrl(sessionId, each.id))}
						alt=""
						draggable={false}
						className={cn("h-28 w-full rounded-md object-cover object-top-left ring-1 ring-border", current && "ring-2 ring-foreground")}
					/>
				);
				const facts = (
					<span className="truncate px-0.5 text-xs text-muted-foreground">
						{each.size.width}×{each.size.height} · <Age at={each.capturedAt} className="" />
					</span>
				);
				const takes = <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{each.takes.length - each.state.dropped.length} takes</span>;
				return (
					<div key={each.id} className="group/frame relative">
						{renaming === each.id ? (
							<div className={cn("flex flex-col gap-1.5 rounded-lg p-1.5", current && "bg-muted")}>
								{capture}
								<span className="flex items-center gap-2 px-0.5">
									<NameField frame={each} onRename={next => onRename(each, next)} onClose={() => setRenaming(null)} />
									{takes}
								</span>
								{facts}
							</div>
						) : (
							<button
								{...activityControl("studio.frame")}
								type="button"
								aria-current={current ? "true" : undefined}
								onClick={() => onSelect(each.id)}
								onDoubleClick={() => setRenaming(each.id)}
								className={cn("flex w-full flex-col gap-1.5 rounded-lg p-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", current && "bg-muted")}
							>
								{capture}
								<span className="flex items-baseline gap-2 px-0.5">
									<span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
									{takes}
								</span>
								{facts}
							</button>
						)}
						{renaming !== each.id && <FrameMenu frame={each} onRename={() => setRenaming(each.id)} onDelete={() => onDelete(each)} />}
					</div>
				);
			})}
		</nav>
	);
}
