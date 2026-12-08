/**
 * `useStudio`: a session's **Studio** as the server keeps it, read again every few seconds while a requested take has
 * not appeared, with the writes the Studio makes: a capture, a frame's state, name, and deletion, and the prompts that
 * ask the session for takes or to build the one kept.
 */
import { useEffect, useState } from "react";
import type { StudioCapture, StudioFrame, StudioList, StudioState } from "../src/shared/studio";
import type { LiveView } from "../src/shared/sessions";
import { apiFetch, getJson, putJson, readJson } from "./api";
import { record } from "./activity";
import { useDashboardActions } from "./components/dashboard-context";
import { toasts, UNDO_MS } from "./components/toaster";
import { addPending, type Pending, waiting } from "./studio-model";
import { withStyleGuide } from "./studio-style";
import { type StudioStyle, useStudioStyle } from "./use-studio-style";

/** How often the Studio reads its frames again while it waits for takes. */
const POLL_MS = 2000;

/** The takes each session's Studio waits for, by omp session id, so they still show as generating when it opens again. */
const pendingBySession = new Map<string, Pending[]>();

/** Frames deleted whose deletion can still be undone, by frame id: every read hides them until the server deletes them. */
const deleting = new Set<string>();

const withoutDeleting = (list: StudioList): StudioList => ({ ...list, frames: list.frames.filter(frame => !deleting.has(frame.id)) });

const query = (sessionId: string, frameId?: string): string => new URLSearchParams({ session: sessionId, ...(frameId && { frame: frameId }) }).toString();

/** `src` of frame `frameId`'s capture or, with `take`, of that take, as an image or a frame loads it. */
export const studioMediaUrl = (sessionId: string, frameId: string, take?: string): string =>
	take ? `/api/studio/take?${query(sessionId, frameId)}&take=${encodeURIComponent(take)}` : `/api/studio/capture?${query(sessionId, frameId)}`;

export interface Studio {
	/** The frames, or `null` until the first read answers. */
	list: StudioList | null;
	/** How many takes each frame still waits for, by frame id. */
	waiting: Map<string, number>;
	/** Saves `capture` as a new frame, and answers it. */
	capture(capture: StudioCapture): Promise<StudioFrame>;
	/** Shows `state` for frame `frameId` at once, and saves it. */
	saveState(frameId: string, state: StudioState): Promise<void>;
	/** Shows `name` for frame `frameId` at once, and saves it. */
	rename(frameId: string, name: string): Promise<void>;
	/** Hides frame `frameId` at once and deletes it once Undo is no longer offered; answers the undo, which shows it again. */
	remove(frameId: string): () => void;
	/** Sends `text` to the session; with `takes`, a take prompt, it adds the style guide and the frame waits for that many more. */
	prompt(text: string, takes?: { frame: StudioFrame; count: number }): void;
	/** The Studio's style guide. */
	style: StudioStyle;
}

export function useStudio({ view, sessionId }: { view: LiveView; sessionId: string }): Studio {
	const [list, setList] = useState<StudioList | null>(null);
	const [pending, setPendingState] = useState<Pending[]>(() => pendingBySession.get(sessionId) ?? []);
	const { request } = useDashboardActions();
	const style = useStudioStyle(sessionId);
	const setPending = (next: Pending[]): void => {
		pendingBySession.set(sessionId, next);
		setPendingState(next);
	};
	const load = async (): Promise<void> => setList(withoutDeleting(await getJson<StudioList>(`/api/studio?${query(sessionId)}`)));
	const setFrames = (change: (frames: StudioFrame[]) => StudioFrame[]): void => setList(current => current && { ...current, frames: change(current.frames) });

	useEffect(() => {
		void load().catch(() => setList({ dir: "", frames: [] }));
	}, [sessionId]);

	const counts = list ? waiting(pending, list.frames, Date.now()) : new Map<string, number>();
	const polling = counts.size > 0;
	useEffect(() => {
		if (!polling) return;
		const timer = setInterval(() => void load().catch(() => {}), POLL_MS);
		return () => clearInterval(timer);
	}, [polling, sessionId]);

	return {
		list,
		waiting: counts,
		capture: async capture => {
			const url = `/api/studio/capture?${query(sessionId)}`;
			record("action", "post /api/studio/capture");
			const frame = await readJson<StudioFrame>(await apiFetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(capture) }));
			setList(current => current && { ...current, frames: [frame, ...current.frames] });
			return frame;
		},
		saveState: async (frameId, state) => {
			const keptBefore = list?.frames.find(frame => frame.id === frameId)?.state.kept ?? null;
			setFrames(frames => frames.map(frame => (frame.id === frameId ? { ...frame, state } : frame)));
			await putJson(`/api/studio/state?${query(sessionId, frameId)}`, state);
			// The server learns the style of a take as it is kept.
			if (state.kept !== null && state.kept !== keptBefore) await style.reload();
		},
		rename: async (frameId, name) => {
			setFrames(frames => frames.map(frame => (frame.id === frameId ? { ...frame, name } : frame)));
			await putJson(`/api/studio/frame?${query(sessionId, frameId)}`, { name });
		},
		remove: frameId => {
			deleting.add(frameId);
			setFrames(frames => frames.filter(frame => frame.id !== frameId));
			const reload = (): void => void load().catch(() => {});
			const timer = setTimeout(async () => {
				record("action", "delete /api/studio/frame");
				try {
					await readJson(await apiFetch(`/api/studio/frame?${query(sessionId, frameId)}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: "{}" }));
					deleting.delete(frameId);
				} catch (err) {
					deleting.delete(frameId);
					reload();
					toasts({ title: "Could not delete the frame", description: err instanceof Error ? err.message : String(err) });
				}
			}, UNDO_MS);
			return () => {
				clearTimeout(timer);
				deleting.delete(frameId);
				reload();
			};
		},
		prompt: (text, takes) => {
			request({ t: "prompt", view, text: takes ? withStyleGuide(text, list?.dir ?? "", style.markdown ?? null) : text, images: [], delivery: "followUp" });
			if (takes) setPending(addPending(pending, takes.frame, takes.count, Date.now()));
		},
		style,
	};
}
