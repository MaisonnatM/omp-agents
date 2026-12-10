/**
 * `BrowserStudio`: the Browser's **Studio**, a design board over a session's app. **Capture** takes the page the
 * Browser shows as a frame; **Five takes** and **Duplicate and improve** ask the session for **Takes** of it, which
 * the filmstrip shows as they arrive; the arrows compare them, Enter keeps one, Backspace drops one, O held shows the
 * original under the take, **Nitpick** asks the session to review a take into fixes the Nitpicks tab accepts, and
 * **Send to session** asks the session to build the take kept.
 */
import { IconBubbleText, IconCamera1, IconCrossMedium, IconCursorClick, IconEyeOpen, IconLayersTwo, IconMagicWand, IconSend } from "central-icons";
import { useEffect, useRef, useState } from "react";
import { isTypingTarget } from "../../src/shared/desktop-bridge";
import type { LiveView } from "../../src/shared/sessions";
import type { StudioFrame } from "../../src/shared/studio";
import { Button } from "@/components/ui/button";
import { TabItem, Tabs, TabsList } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { activityControl } from "../activity";
import { shortcutLabels, useShortcuts } from "../shortcuts";
import { changePrompt, drop, filmstrip, FIVE_TAKES, fiveTakesPrompt, frameAfterDelete, frameName, implementPrompt, improvePrompt, itemName, keep, ORIGINAL, selectionAfterDrop, step } from "../studio-model";
import { pageStyleSample } from "../studio-style";
import { nitpickPrompt, nitpickStatus } from "../studio-nitpicks-model";
import { elementName, type Point, pointedElement } from "../studio-point";
import { useAction } from "../use-action";
import { useStudio } from "../use-studio";
import { useNitpicks } from "../use-nitpicks";
import { inertAround, ToolbarButton } from "./browser-toolbar";
import { Kbd } from "./kbd";
import { fileBase64 } from "./prompt-attachments";
import { StudioFrames } from "./studio-frames";
import { PointedElement } from "./studio-point";
import { Spinner } from "./spinner";
import { Filmstrip, StudioStage } from "./studio-stage";
import { StudioStyleTab } from "./studio-style";
import { type NitpickPreview, NitpicksPanel } from "./studio-nitpicks";
import { offerUndo, toasts } from "./toaster";

/** A thin rule between groups of buttons. */
const Divider = () => <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />;

/** What the Studio reads of the Browser: a PNG of its page, the page's address and title, its style probe's counts, and whether it emulates a **Screen size**, whose capture is at 1×. */
export interface StudioBrowser {
	capture: () => Promise<Uint8Array | null>;
	page: () => { url: string; title: string };
	pageStyle: () => Promise<unknown>;
	emulated: boolean;
}

/** A change asked for in the prompt box, as the box lists it. */
interface Ask {
	id: number;
	on: string;
	text: string;
}

let nextAskId = 0;

/**
 * Live session `view`'s Studio over the page `browser` shows, covering the window below its header until `onClose`, as
 * the Canvas does. While the session is `working`, a prompt waits for its turn to end, and closing the Studio shows it.
 */
export function BrowserStudio({ view, sessionId, browser, working, onClose }: { view: LiveView; sessionId: string; browser: StudioBrowser; working: boolean; onClose: () => void }) {
	const studio = useStudio({ view, sessionId });
	const frames = studio.list?.frames ?? [];
	const dir = studio.list?.dir ?? "";
	const [frameId, setFrameId] = useState<string | null>(null);
	const frame = frames.find(each => each.id === frameId) ?? frames[0] ?? null;
	/** The filmstrip item each frame shows, by frame id; a frame not in it, or whose item left, shows the original. */
	const [selections, setSelections] = useState<Record<string, string>>({});
	const items = frame ? filmstrip(frame) : [];
	const chosen = frame ? selections[frame.id] : undefined;
	const item = chosen !== undefined && items.includes(chosen) ? chosen : ORIGINAL;
	const select = (next: string): void => {
		if (frame) setSelections(current => ({ ...current, [frame.id]: next }));
	};
	const [held, setHeld] = useState(false);
	const [pinned, setPinned] = useState(false);
	const original = held || pinned;
	const [asks, setAsks] = useState<Ask[]>([]);
	const [ask, setAsk] = useState("");
	/** Whether a press in the take shown picks an element, which only a take, not the original, can. */
	const [pointing, setPointing] = useState(false);
	const [point, setPoint] = useState<Point | null>(null);
	const element = pointedElement(point, frame, item);
	const askRef = useRef<HTMLTextAreaElement>(null);
	const rootRef = useRef<HTMLDivElement>(null);
	const kept = frame?.takes.find(take => take.file === frame.state.kept) ?? null;
	const [panel, setPanel] = useState<"ask" | "nitpicks" | "style">("ask");
	const nitpicks = useNitpicks({ sessionId, frameId: frame?.id ?? null, take: item === ORIGINAL ? null : item });
	const [preview, setPreview] = useState<NitpickPreview | null>(null);
	useEffect(() => setPreview(null), [frame?.id, item]);
	const previewed = panel === "nitpicks" && preview ? nitpicks.review?.nitpicks.find(nitpick => nitpick.id === preview.id) : undefined;
	const openNitpicks = nitpicks.review?.nitpicks.filter(nitpick => nitpickStatus(nitpick) === "open").length ?? 0;

	// What the Studio covers leaves the tab order and the accessibility tree; the focus goes back to the Browser's Studio button after.
	useEffect(() => {
		const root = rootRef.current;
		if (!root) return;
		const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const restore = inertAround(root);
		root.focus();
		return () => {
			restore();
			opener?.focus();
		};
	}, []);
	// O shows the original only while it is held: its release comes up through the Studio, and the window's blur covers a release elsewhere.
	useEffect(() => {
		if (!held) return;
		const release = (): void => setHeld(false);
		window.addEventListener("blur", release);
		return () => window.removeEventListener("blur", release);
	}, [held]);

	// Once a frame waited for has every take, a toast says so.
	const waitedFor = useRef(new Set<string>());
	useEffect(() => {
		for (const id of waitedFor.current) {
			if (studio.waiting.has(id) || !frames.some(each => each.id === id)) continue;
			waitedFor.current.delete(id);
			toasts({ title: "Takes ready", description: "Arrow keys compare them, Enter keeps one." });
		}
		for (const id of studio.waiting.keys()) waitedFor.current.add(id);
	});

	const capture = useAction(async () => {
		const png = await browser.capture();
		if (!png) throw new Error("The Browser shows no page to capture.");
		const counts = browser.pageStyle();
		const blob = new Blob([new Uint8Array(png)], { type: "image/png" });
		const bitmap = await createImageBitmap(blob);
		const density = browser.emulated ? 1 : window.devicePixelRatio || 1;
		const size = { width: Math.round(bitmap.width / density), height: Math.round(bitmap.height / density) };
		bitmap.close();
		const { url, title } = browser.page();
		const made = await studio.capture({ png: await fileBase64(blob), url, title, size });
		setFrameId(made.id);
		// The style guide learns what the page shows.
		await studio.style.learn(pageStyleSample(await counts));
	}, "Could not capture the page");

	const save = useAction(async (target: StudioFrame, state: StudioFrame["state"]) => studio.saveState(target.id, state), "Could not save the Studio");
	const rename = useAction(async (target: StudioFrame, name: string) => studio.rename(target.id, name), "Could not rename the frame");
	const deleteFrame = (target: StudioFrame): void => {
		if (target.id === frame?.id) setFrameId(frameAfterDelete(frames.map(each => each.id), target.id));
		const undo = studio.remove(target.id);
		offerUndo("studio-delete-frame", `Deleted ${frameName(target)}`, () => {
			undo();
			setFrameId(target.id);
		});
	};

	const keepItem = (): void => {
		if (!frame) return;
		save.run(frame, keep(frame.state, item));
		toasts({ title: item === ORIGINAL ? "Kept the original" : `Kept ${itemName(frame, item)}` });
	};
	const dropItem = (): void => {
		if (!frame || item === ORIGINAL) return;
		const before = frame.state;
		const dropped = item;
		save.run(frame, drop(before, dropped));
		select(selectionAfterDrop(items, dropped));
		offerUndo("studio-drop", `Dropped ${itemName(frame, dropped)}`, () => {
			save.run(frame, before);
			setSelections(current => ({ ...current, [frame.id]: dropped }));
		});
	};

	/** Whether the focus is on a control whose own Enter or Space should act, rather than the Studio's keys. */
	const onControl = (): boolean => document.activeElement instanceof Element && document.activeElement.closest("button, a, [role=slider]") !== null;

	useShortcuts({
		studioClose: () => {
			const focused = document.activeElement;
			if (focused instanceof HTMLElement && isTypingTarget(focused)) return void focused.blur();
			if (pointing) return void setPointing(false);
			onClose();
		},
		studioPrevious: () => (frame ? select(step(items, item, -1)) : false),
		studioNext: () => (frame ? select(step(items, item, 1)) : false),
		studioKeep: () => (frame && !onControl() ? keepItem() : false),
		studioDrop: () => (frame && item !== ORIGINAL ? dropItem() : false),
		studioOriginal: () => (frame && item !== ORIGINAL ? setHeld(true) : false),
	});

	/** Says what the Studio asked; while the session works on another turn, that the ask waits for it. */
	const asked = (title: string): void => {
		toasts({ title, ...(working && { description: "The session is busy. It starts once its current turn ends." }) });
	};
	const fiveTakes = (): void => {
		if (!frame) return;
		studio.prompt(fiveTakesPrompt(dir, frame), { frame, count: FIVE_TAKES });
		asked("Asked the session for five takes");
	};
	const improve = (): void => {
		if (!frame) return;
		studio.prompt(improvePrompt(dir, frame, item), { frame, count: 1 });
		asked(`Asked the session to improve ${itemName(frame, item)}`);
	};
	const sendAsk = (): void => {
		const text = ask.trim();
		if (!frame || !text) return;
		studio.prompt(changePrompt(dir, frame, item, text, element), { frame, count: 1 });
		setAsks(current => [...current, { id: nextAskId++, on: [frameName(frame), itemName(frame, item), ...(element ? [elementName(element)] : [])].join(" · "), text }]);
		setAsk("");
		setPoint(null);
	};
	const nitpick = (): void => {
		const take = frame?.takes.find(each => each.file === item);
		if (!frame || !take) return;
		studio.prompt(nitpickPrompt(dir, frame, take));
		nitpicks.requested();
		setPanel("nitpicks");
		asked(`Asked the session to review ${take.name}`);
	};
	const send = (): void => {
		if (!frame || !kept) return;
		studio.prompt(implementPrompt(dir, frame, kept));
		asked(`Sent ${kept.name} to the session`);
	};

	return (
		<div
			ref={rootRef}
			role="region"
			aria-label="Studio"
			// The toasts read it to sit over the stage, clear of the Studio's buttons.
			data-studio=""
			onKeyUp={event => event.key.toLowerCase() === "o" && setHeld(false)}
			tabIndex={-1}
			// It covers the window below the header (`WindowHeader`, one header height tall), whose window buttons and drag strip stay usable, as the Canvas does.
			className="fixed inset-x-0 top-(--title-bar-height) bottom-0 z-30 flex flex-col bg-background outline-none"
		>
			<div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-border px-1.5">
				<ToolbarButton label="Close Studio" control="studio.close" shortcut={shortcutLabels("studioClose")} disabled={false} onClick={onClose}>
					<IconCrossMedium />
				</ToolbarButton>
				<Divider />
				<h2 className="shrink-0 px-1.5 text-sm font-medium">Studio</h2>
				<span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{frame ? frame.url : ""}</span>
				{working && (
					<Tooltip content="Close the Studio to follow the session's work" side="bottom">
						<Button {...activityControl("studio.session")} variant="ghost" size="compact" className="mr-1 text-muted-foreground" onClick={onClose}>
							<Spinner size={14} className="mr-1.5" />
							Session working
						</Button>
					</Tooltip>
				)}
				<Button {...activityControl("studio.capture")} variant="outline" size="compact" leadingIcon={IconCamera1} loading={capture.pending} onClick={() => capture.run()}>
					Capture
				</Button>
				<Tooltip content={kept ? `Ask the session to build ${kept.name} in the app` : "Keep a take first"} side="bottom">
					<Button {...activityControl("studio.send")} size="compact" leadingIcon={IconSend} disabled={!kept} className="ml-1" onClick={send}>
						Send to session
					</Button>
				</Tooltip>
			</div>
			<div className="flex min-h-0 flex-1">
				<StudioFrames sessionId={sessionId} frames={frames} selected={frame?.id ?? null} onSelect={setFrameId} onRename={(target, name) => rename.run(target, name)} onDelete={deleteFrame} />
				{frame === null ? (
					<div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
						{studio.list !== null && (
							<>
								<p>Capture the page the Browser shows, then ask the session for takes of it.</p>
								<Button {...activityControl("studio.capture")} variant="outline" size="sm" leadingIcon={IconCamera1} loading={capture.pending} onClick={() => capture.run()}>
									Capture this page
								</Button>
							</>
						)}
					</div>
				) : (
					<>
						<section aria-label="Stage" className="flex min-w-0 flex-1 flex-col">
							<div className="flex h-11 shrink-0 items-center gap-1.5 border-b border-border px-3">
								<h3 className="min-w-0 truncate text-sm font-medium">
									{frameName(frame)} <span className="text-muted-foreground">/ {itemName(frame, item)}</span>
								</h3>
								<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
									{frame.size.width}×{frame.size.height}
								</span>
								<span className="flex-1" />
								<Button {...activityControl("studio.five-takes")} variant="outline" size="compact" leadingIcon={IconLayersTwo} onClick={fiveTakes}>
									Five takes
								</Button>
								<Button {...activityControl("studio.improve")} variant="outline" size="compact" leadingIcon={IconMagicWand} onClick={improve}>
									Duplicate and improve
								</Button>
								<Tooltip content="Ask the session to review this take and list fixes to accept" side="bottom" disabled={item === ORIGINAL}>
									<Button {...activityControl("studio.nitpick")} variant="outline" size="compact" leadingIcon={IconBubbleText} disabled={item === ORIGINAL} onClick={nitpick}>
										Nitpick
									</Button>
								</Tooltip>
								<Tooltip content={item === ORIGINAL ? "Pick a take first" : "Point at one element of the take to change only it"} side="bottom">
									<Button
										{...activityControl("studio.point")}
										variant="outline"
										size="compact"
										leadingIcon={IconCursorClick}
										aria-pressed={pointing && item !== ORIGINAL}
										active={pointing && item !== ORIGINAL}
										disabled={item === ORIGINAL}
										onClick={() => setPointing(!pointing)}
									>
										Point
									</Button>
								</Tooltip>
								<Tooltip content="Hold O to see the original under the take" side="bottom" disabled={item === ORIGINAL}>
									<Button
										{...activityControl("studio.original")}
										variant="outline"
										size="compact"
										leadingIcon={IconEyeOpen}
										aria-pressed={original}
										active={original}
										disabled={item === ORIGINAL}
										onClick={() => setPinned(!pinned)}
									>
										Original
										<Kbd size="sm" aria-hidden>
											O
										</Kbd>
									</Button>
								</Tooltip>
							</div>
							<StudioStage
								key={nitpicks.review?.takeChangedAt}
								sessionId={sessionId}
								frame={frame}
								item={item}
								original={original && !previewed}
								src={previewed && preview ? nitpicks.previewUrl(previewed.id, preview.side) : undefined}
								label={previewed && preview ? `${preview.side === "before" ? "Before" : "After"}: ${previewed.title}` : undefined}
								point={{
									on: pointing && item !== ORIGINAL && !previewed,
									selector: element?.selector ?? null,
									onPick: picked => {
										setPoint({ frameId: frame.id, take: item, element: picked });
										setPointing(false);
										askRef.current?.focus();
									},
									onEscape: () => setPointing(false),
								}}
							/>
							<div className="shrink-0 border-t border-border">
								<div className="flex h-9 items-center gap-3 px-4 text-xs text-muted-foreground">
									<span className="font-medium text-foreground">Takes</span>
									<span className="flex-1" />
									<span className="flex items-center gap-1">
										<Kbd size="sm">←</Kbd>
										<Kbd size="sm">→</Kbd> move
									</span>
									<span className="flex items-center gap-1">
										<Kbd size="sm">↵</Kbd> keep
									</span>
									<span className="flex items-center gap-1">
										<Kbd size="sm">⌫</Kbd> drop
									</span>
									<span className="flex items-center gap-1">
										hold <Kbd size="sm">O</Kbd> compare
									</span>
								</div>
								<Filmstrip sessionId={sessionId} frame={frame} selected={item} generating={studio.waiting.get(frame.id) ?? 0} onSelect={select} onShowSession={onClose} />
							</div>
						</section>
						<aside aria-label={panel === "nitpicks" ? "Nitpicks" : panel === "style" ? "Style guide" : "Ask for a change"} className="flex w-80 shrink-0 flex-col border-l border-border">
							<div className="shrink-0 border-b border-border p-2">
								<Tabs size="compact" value={panel} onValueChange={value => setPanel(value as typeof panel)}>
									<TabsList aria-label="Side panel">
										<TabItem {...activityControl("studio.panel")} value="ask" label="Ask" />
										<TabItem {...activityControl("studio.panel")} value="nitpicks" label="Nitpicks" badge={openNitpicks || undefined} aria-label={openNitpicks ? `Nitpicks, ${openNitpicks} open` : undefined} />
										<TabItem {...activityControl("studio.panel")} value="style" label="Style" tooltip="The style guide every take prompt includes" />
									</TabsList>
								</Tabs>
							</div>
							{panel === "style" ? (
								<StudioStyleTab style={studio.style} />
							) : panel === "nitpicks" ? (
								<NitpicksPanel frame={frame} item={item} nitpicks={nitpicks} preview={preview} onPreview={setPreview} onNitpick={nitpick} />
							) : (
								<>
									<div className="min-h-0 flex-1 overflow-y-auto p-3">
										{asks.length === 0 ? (
											<p className="text-xs text-muted-foreground">Ask for a change to the take shown, or Point at one element of it. The session writes it as a new take.</p>
										) : (
											<ol className="flex flex-col gap-3">
												{asks.map(each => (
													<li key={each.id} className="flex flex-col gap-1">
														<span className="text-xs text-muted-foreground">You · on {each.on}</span>
														<p className="rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap">{each.text}</p>
													</li>
												))}
											</ol>
										)}
									</div>
									<form
										className="flex shrink-0 flex-col gap-2 border-t border-border p-3"
										onSubmit={event => {
											event.preventDefault();
											sendAsk();
										}}
									>
										<label htmlFor="studio-ask" className="truncate text-xs text-muted-foreground">
											To {frameName(frame)} · {itemName(frame, item)}
										</label>
										{element && <PointedElement element={element} onClear={() => setPoint(null)} />}
										<textarea
											{...activityControl("studio.ask")}
											ref={askRef}
											id="studio-ask"
											value={ask}
											rows={3}
											placeholder={element ? "Make it the primary action" : "Make the header sticky"}
											onChange={event => setAsk(event.target.value)}
											className="w-full resize-none rounded-md border border-border bg-background px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
										/>
										<Button type="submit" size="compact" leadingIcon={IconSend} disabled={!ask.trim()} className="self-end">
											Send
										</Button>
									</form>
								</>
							)}
						</aside>
					</>
				)}
			</div>
		</div>
	);
}
