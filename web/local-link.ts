/** A click on an address on this computer that a session's message names: it opens the page, or, when no server answers there, says so and offers to start it again. */
import type { MouseEvent } from "react";
import { errorText } from "../src/json";
import type { SessionPlayground } from "../src/shared/processes";
import { getJson } from "./api";
import { loadingToast, settleToast, toasts } from "./components/toaster";
import { writeStartPlayground } from "./reads";

const openPage = (url: string): void => {
	window.open(url, "_blank", "noopener,noreferrer");
};

async function startAgain(sessionId: string, url: string, host: string): Promise<void> {
	const id = loadingToast({ title: `Starting ${host}…` });
	try {
		await writeStartPlayground(sessionId, url);
	} catch (error) {
		settleToast(id, { title: `Cannot start ${host}`, description: errorText(error) });
		return;
	}
	openPage(url);
	// A browser may block a page opened several seconds after the click.
	settleToast(id, { title: `Started ${host}`, description: "If its page did not open, click the link again." });
}

async function openOrOffer(sessionId: string, url: string): Promise<void> {
	// A failed check says nothing about the page, so the link then opens as any other.
	const server = await getJson<SessionPlayground | null>(`/api/session-playground?${new URLSearchParams({ session: sessionId, url })}`).catch(() => null);
	if (server === null || server.running) return openPage(url);
	const { host } = new URL(url);
	const id = `local-link:${host}`;
	if (!server.restartable) {
		toasts({ id, title: `Nothing answers at ${host}`, description: "Its server stopped, and this session has no command that is safe to run again. Ask the session to start it, after Resume if it is read-only." });
		return;
	}
	toasts({
		id,
		title: `Nothing answers at ${host}`,
		description: "Its server stopped.",
		action: {
			label: "Start again",
			dismiss: false,
			onAction: () => {
				toasts.dismiss(id);
				void startAgain(sessionId, url, host);
			},
		},
	});
}

/** Handles a plain click on session `sessionId`'s link to `url`; one with a modifier key keeps what the browser does with it. */
export function openLocalLink(event: MouseEvent, sessionId: string, url: string): void {
	if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
	event.preventDefault();
	void openOrOffer(sessionId, url);
}
