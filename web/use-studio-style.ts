/** `useStudioStyle`: a session's **Studio**'s **Style guide** as the server keeps it, with the user's edit and a page's sample to learn. */
import { useEffect, useRef, useState } from "react";
import { isEmptySample, type StudioStyleView, type StyleSample } from "../src/shared/studio-style";
import { record } from "./activity";
import { apiFetch, getJson, putJson, readJson } from "./api";

export interface StudioStyle {
	/** The guide's text: `undefined` until the first read answers, `null` before the Studio learned anything. */
	markdown: string | null | undefined;
	/** Saves `markdown`, the user's edit. */
	save(markdown: string): Promise<void>;
	/** Merges what a page shows into the guide. */
	learn(sample: StyleSample): Promise<void>;
	/** Reads the guide again, as after keeping a take, which the server learns from. */
	reload(): Promise<void>;
}

export function useStudioStyle(sessionId: string): StudioStyle {
	const [markdown, setMarkdown] = useState<string | null | undefined>(undefined);
	// The session whose guide the last answer belongs to, so a late answer for another session shows nothing.
	const current = useRef(sessionId);
	current.current = sessionId;
	const url = (path = ""): string => `/api/studio/style${path}?${new URLSearchParams({ session: sessionId })}`;
	const show = (session: string, view: StudioStyleView): void => {
		if (current.current === session) setMarkdown(view.markdown);
	};
	const reload = async (): Promise<void> => show(sessionId, await getJson<StudioStyleView>(url()));

	useEffect(() => {
		setMarkdown(undefined);
		void reload().catch(() => setMarkdown(null));
	}, [sessionId]);

	return {
		markdown,
		reload,
		save: async next => show(sessionId, await putJson<StudioStyleView>(url(), { markdown: next })),
		learn: async sample => {
			if (isEmptySample(sample)) return;
			record("action", "post /api/studio/style/learn");
			show(sessionId, await readJson<StudioStyleView>(await apiFetch(url("/learn"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sample) })));
		},
	};
}
