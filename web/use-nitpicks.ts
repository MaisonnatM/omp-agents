/**
 * `useNitpicks`: the review of the take the Studio shows, read again every few seconds while a requested review has not
 * arrived, with the decisions the Nitpicks tab makes and the address of a nitpick's before or after preview.
 */
import { useEffect, useRef, useState } from "react";
import type { NitpickAction, StudioReview } from "../src/shared/studio-nitpicks";
import { apiFetch, getJson, readJson } from "./api";
import { record } from "./activity";
import { reviewComing } from "./studio-nitpicks-model";

/** How often the Studio reads a take's review again while it waits for one. */
const POLL_MS = 2000;

/** When each take's review was asked for, by session, frame, and take, so it still shows as coming when the Studio opens again. */
const requestedAt = new Map<string, number>();

export interface Nitpicks {
	/** The take's review; `null` while it has none, `undefined` until the first read answers. */
	review: StudioReview | null | undefined;
	/** Why the review could not be read, such as a file that is no review. */
	error: string | null;
	/** Whether a review asked for has not arrived yet. */
	coming: boolean;
	/** Marks a review as asked for now. */
	requested(): void;
	/** Does `action` to the nitpicks `ids`, and shows the review the server answers. */
	decide(action: NitpickAction["action"], ids: number[]): Promise<void>;
	/** `src` of the take without (`before`) or with (`after`) nitpick `id`. */
	previewUrl(id: number, side: "before" | "after"): string;
}

/** The review of take `take` of frame `frameId`; `take` null, as on the original, reads nothing. */
export function useNitpicks({ sessionId, frameId, take }: { sessionId: string; frameId: string | null; take: string | null }): Nitpicks {
	const [review, setReview] = useState<StudioReview | null | undefined>(undefined);
	const [error, setError] = useState<string | null>(null);
	const key = frameId && take ? `${sessionId}/${frameId}/${take}` : null;
	const [asked, setAsked] = useState<number | undefined>(undefined);
	const query = frameId && take ? new URLSearchParams({ session: sessionId, frame: frameId, take }).toString() : "";

	/** The take whose review the Studio shows now, so an answer about one it left is dropped. */
	const shown = useRef(key);
	shown.current = key;
	const show = (asking: string | null, next: StudioReview | null): void => {
		if (shown.current !== asking) return;
		setReview(next);
		setError(null);
	};

	const load = async (): Promise<void> => {
		const asking = key;
		try {
			show(asking, await getJson<StudioReview | null>(`/api/studio/nitpicks?${query}`));
		} catch (err) {
			if (shown.current === asking) setError(err instanceof Error ? err.message : String(err));
		}
	};

	useEffect(() => {
		setReview(undefined);
		setError(null);
		setAsked(key ? requestedAt.get(key) : undefined);
		if (key) void load();
	}, [key]);

	const coming = reviewComing(asked, review ?? null, Date.now());
	useEffect(() => {
		if (!coming) return;
		const timer = setInterval(() => void load(), POLL_MS);
		return () => clearInterval(timer);
	}, [coming, key]);

	return {
		review,
		error,
		coming,
		requested: () => {
			if (!key) return;
			const now = Date.now();
			requestedAt.set(key, now);
			setAsked(now);
		},
		decide: async (action, ids) => {
			const asking = key;
			record("action", `post /api/studio/nitpicks ${action}`);
			const body: NitpickAction = { action, ids };
			show(asking, await readJson<StudioReview>(await apiFetch(`/api/studio/nitpicks?${query}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })));
		},
		// The take's change time makes a new address once it changes, so the stage loads the preview again.
		previewUrl: (id, side) => `/api/studio/nitpick?${query}&nitpick=${id}&side=${side}&v=${review?.takeChangedAt ?? 0}`,
	};
}
