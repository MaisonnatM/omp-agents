/**
 * `useCanvas`: a session's **Canvas**, its frames, the edits its inspector made, their undo, and **Apply**, which sends
 * them to the session as one message; once the session's turn ends, the frames' pages say which edits the source now
 * renders, and those leave.
 */
import { useEffect, useRef, useState } from "react";
import type { CanvasField, CanvasOverride, InspectedElement } from "../src/shared/canvas";
import type { ScreenChoice } from "../src/shared/desktop-bridge";
import type { LiveView, PromptImage } from "../src/shared/sessions";
import {
	addFrame,
	type CanvasDoc,
	type CanvasEdit,
	type CanvasFrame,
	type CanvasHistory,
	canvasDocOf,
	canvasPrompt,
	dropFrame,
	editCount,
	editId,
	type FrameSize,
	frameSize,
	historyOf,
	markSent,
	moveFrame,
	overridesFor,
	record,
	redo,
	removeEdit,
	undo,
	setEdit,
	settle,
	unsent,
	updateFrame,
} from "./canvas-model";
import { useDashboardActions } from "./components/dashboard-context";
import { fileBase64 } from "./components/prompt-attachments";
import { toasts } from "./components/toaster";
import { expiringStrings } from "./expiring-strings";
import { useAction } from "./use-action";
import type { CanvasGuest } from "./use-webview";

/** How long a session's Canvas is kept once unchanged: 30 days, as the Browser keeps its address. */
const KEPT_FOR = 30 * 24 * 60 * 60 * 1000;
const stored = expiringStrings("omp-agents.canvas", KEPT_FOR);

/** How long after the session's turn ends the frames' pages are checked, so hot reload had time to swap the code. */
const SETTLE_DELAY_MS = 1500;

/** The element the inspector shows, in the frame it was picked in, on the page that frame showed. */
export interface CanvasSelection {
	frameId: string;
	page: string;
	size: FrameSize;
	element: InspectedElement;
}

/** A frame's page as the Canvas reaches it: the guest in its webview, the page it shows, and a picture of it. */
export interface FrameGuest {
	guest: CanvasGuest;
	page: string;
	capture: () => Promise<Uint8Array | null>;
}

/** What a field of the selection shows: its value, with every edit on, and the edit that set it, if any. */
export interface FieldValue {
	value: string;
	edit: CanvasEdit | null;
}

export interface Canvas {
	doc: CanvasDoc;
	selection: CanvasSelection | null;
	/** The selection's field `field`: the edit limited to its frame's size wins over one at every size, which wins over the source. */
	fieldValue(field: CanvasField): FieldValue;
	/** Records `to` in `field` of the selection, at its frame's size alone when `onlyHere`, and shows it in every frame of that page. */
	setField(field: CanvasField, to: string, onlyHere: boolean): void;
	/** Takes the element a frame's page picked, which the inspector shows. */
	pick(frameId: string, element: InspectedElement): void;
	clearSelection(): void;
	remove(id: string): void;
	undo(): void;
	redo(): void;
	canUndo: boolean;
	canRedo: boolean;
	addFrame(path: string, screen: ScreenChoice): void;
	moveFrame(id: string, x: number, y: number): void;
	/** Changes what a frame shows; a page it navigates to becomes its page. */
	updateFrame(id: string, change: Partial<Pick<CanvasFrame, "path" | "screen">>): void;
	dropFrame(id: string): void;
	/** Wires `frameId`'s page, or unwires it for `null`, as its webview mounts and goes. */
	attach(frameId: string, frame: FrameGuest | null): void;
	/** What the page of `frameId` shows over the app now. */
	overridesOf(frame: CanvasFrame, page: string): CanvasOverride[];
	/** The edits the next **Apply** sends: every one not awaiting the session. */
	unsent: readonly CanvasEdit[];
	/** Sends {@link Canvas.unsent} to the session as one message, with a picture of each frame they show in. */
	apply(): void;
	applying: boolean;
	/** Asks the frames' pages which sent edits the source now renders, and drops those; the rest come back as missed. */
	check(): void;
	checking: boolean;
}

/**
 * Live session `view`'s Canvas, kept per omp session `sessionId`, over its app at `origin`. `working` is whether the
 * session runs a turn: once one ends after an **Apply**, the frames' pages are checked.
 */
export function useCanvas({ view, sessionId, origin, working }: { view: LiveView; sessionId: string; origin: string; working: boolean }): Canvas {
	const [history, setHistory] = useState<CanvasHistory>(() => historyOf(canvasDocOf(stored.get(sessionId))));
	const { doc } = history;
	const [selection, setSelection] = useState<CanvasSelection | null>(null);
	const guests = useRef(new Map<string, FrameGuest>());
	const { request } = useDashboardActions();

	useEffect(() => stored.set(sessionId, doc.frames.length === 0 && doc.edits.length === 0 ? null : JSON.stringify(doc)), [doc, sessionId]);

	/** Shows in frame `frameId`'s page the edits of its page and size. */
	const renderFrame = (frameId: string): void => {
		const frame = doc.frames.find(each => each.id === frameId);
		const wired = guests.current.get(frameId);
		if (frame && wired) wired.guest.render(overridesFor(doc.edits, wired.page, frameSize(frame)));
	};

	// Each frame's page shows the edits of its page and size, again whenever they change.
	useEffect(() => {
		for (const frame of doc.frames) renderFrame(frame.id);
	}, [doc.edits]);

	/** Changes the frames, which undo leaves alone. */
	const setDoc = (change: (current: CanvasDoc) => CanvasDoc): void => setHistory(current => ({ ...current, doc: change(current.doc) }));

	/** Reads the selection again from frame `frameId`'s page, as the app renders it now, so its fields and the next edit's `from` are current. */
	const reinspect = async (frameId: string): Promise<void> => {
		const wired = guests.current.get(frameId);
		if (selection?.frameId !== frameId || !wired) return;
		const element = await wired.guest.inspect(selection.element.target.selector);
		if (element) setSelection(current => (current?.frameId === frameId && current.element.target.selector === element.target.selector ? { ...current, element } : current));
	};

	const fieldValue = (field: CanvasField): FieldValue => {
		if (selection === null) return { value: "", edit: null };
		const { page, size, element } = selection;
		const ids = [editId(page, element.target, field, size), editId(page, element.target, field, null)];
		const found = ids.map(id => doc.edits.find(each => each.id === id)).find(each => each !== undefined) ?? null;
		const source = field === "text" ? (element.text ?? "") : (element.computed[field] ?? "");
		return { value: found?.to ?? source, edit: found };
	};

	const apply = useAction(async () => {
		const sending = unsent(doc);
		if (sending.length === 0) return;
		const pictures = await Promise.all(
			doc.frames.map(frame => {
				const wired = guests.current.get(frame.id);
				return wired && overridesFor(sending, wired.page, frameSize(frame)).length > 0 ? wired.capture() : null;
			}),
		);
		const images: PromptImage[] = await Promise.all(
			pictures.filter(png => png !== null).map(async png => ({ data: await fileBase64(new Blob([new Uint8Array(png)], { type: "image/png" })), mimeType: "image/png" })),
		);
		request({ t: "prompt", view, text: canvasPrompt(sending, origin, images.length), images, delivery: "followUp" });
		const sent = new Set(sending.map(each => each.id));
		setHistory(current => historyOf(markSent(current.doc, sent)));
		toasts({ title: `Sent ${editCount(sending.length)} to the session` });
	}, "Could not send the changes");

	const check = useAction(async () => {
		const sent = doc.edits.filter(each => each.status === "sent");
		const checked = new Set<string>();
		const missed = new Set<string>();
		for (const frame of doc.frames) {
			const wired = guests.current.get(frame.id);
			if (!wired) continue;
			const overrides = overridesFor(sent, wired.page, frameSize(frame));
			if (overrides.length === 0) continue;
			const reproduced = new Set(await wired.guest.settle(overrides));
			for (const { id } of overrides) {
				checked.add(id);
				if (!reproduced.has(id)) missed.add(id);
			}
		}
		const reproduced = new Set([...checked].filter(id => !missed.has(id)));
		setDoc(current => settle(current, checked, reproduced));
		if (selection) await reinspect(selection.frameId);
		if (checked.size > 0) toasts({ title: missed.size === 0 ? "The source renders every change" : `${editCount(missed.size)} not in the source yet` });
	}, "Could not check the changes");

	// A turn that ends while edits await it is the session's answer to them, so the frames' pages are checked once hot reload landed.
	const wasWorking = useRef(working);
	const awaiting = doc.edits.some(each => each.status === "sent");
	useEffect(() => {
		const ended = wasWorking.current && !working;
		wasWorking.current = working;
		if (!ended || !awaiting) return;
		const timer = setTimeout(() => check.run(), SETTLE_DELAY_MS);
		return () => clearTimeout(timer);
	}, [working, awaiting]);

	return {
		doc,
		selection,
		fieldValue,
		setField: (field, to, onlyHere) => {
			if (selection === null) return;
			const { page, size, element } = selection;
			const from = field === "text" ? (element.text ?? "") : (element.computed[field] ?? "");
			setHistory(current => record(current, each => setEdit(each, { page, target: element.target, field, from, to, only: onlyHere ? size : null })));
		},
		pick: (frameId, element) => {
			const frame = doc.frames.find(each => each.id === frameId);
			const wired = guests.current.get(frameId);
			if (!frame || !wired) return;
			setSelection({ frameId, page: wired.page, size: frameSize(frame), element });
			for (const other of guests.current.values()) other.guest.select(other.page === wired.page ? element.target.selector : null);
		},
		clearSelection: () => {
			setSelection(null);
			for (const other of guests.current.values()) other.guest.select(null);
		},
		remove: id => setHistory(current => record(current, each => removeEdit(each, id))),
		undo: () => setHistory(undo),
		redo: () => setHistory(redo),
		canUndo: history.back.length > 0,
		canRedo: history.forward.length > 0,
		addFrame: (path, screen) => setDoc(current => addFrame(current, path, screen)),
		moveFrame: (id, x, y) => setDoc(current => moveFrame(current, id, x, y)),
		updateFrame: (id, change) => setDoc(current => updateFrame(current, id, change)),
		dropFrame: id => {
			guests.current.delete(id);
			if (selection?.frameId === id) setSelection(null);
			setDoc(current => dropFrame(current, id));
		},
		attach: (frameId, frame) => {
			if (frame === null) return void guests.current.delete(frameId);
			guests.current.set(frameId, frame);
			renderFrame(frameId);
			void reinspect(frameId);
		},
		overridesOf: (frame, page) => overridesFor(doc.edits, page, frameSize(frame)),
		unsent: unsent(doc),
		apply: () => apply.run(),
		applying: apply.pending,
		check: () => check.run(),
		checking: check.pending,
	};
}
