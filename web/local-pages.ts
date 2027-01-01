/** A click on a conversation's link to a page on this computer: it opens when its server answers, else a toast says so and offers to start it again. */
import { createContext } from "react";
import { portOf } from "../src/shared/desktop-bridge";
import { errorText } from "../src/json";
import type { LocalPage } from "../src/shared/processes";
import type { LiveView, RosterHost } from "../src/shared/sessions";
import { getJson } from "./api";
import { loadingToast, settleToast, toasts } from "./components/toaster";
import { startServer } from "./start-server";
import type { Dashboard } from "./use-dashboard";

/** What can start a conversation's stopped servers again: its live session, or, when that cannot, what the user does instead. */
export type LinkSession = { view: LiveView; request: Dashboard["request"] } | { advice: string };

/** The session whose conversation a link is in; `null` for any other text, whose links open unchecked. */
export const LinkSessionContext = createContext<LinkSession | null>(null);

/** What to do about a stopped server of a session that has ended. */
export const endedAdvice = (resumable: boolean): string =>
	resumable ? "This session has ended. Resume it, then click the link again." : "This session has ended and cannot be resumed. Start the server yourself in a terminal.";

/** Why a live view's session cannot start its server again, with what to do instead; `null` when it can. */
export function serverAdvice(host: RosterHost | null, lastHost: RosterHost | null): string | null {
	if (host === null) return endedAdvice(!(lastHost?.source === "dashboard" && lastHost.private));
	return host.control.phase === "live" && !host.control.readOnly ? null : "The dashboard cannot message this session now. Start the server where the session runs.";
}

/** How long a click waits for the dashboard's answer before the link opens anyway; the server itself answers sooner. */
const CHECK_TIMEOUT_MS = 1000;

/** How long **Start again** stays. */
const OFFER_MS = 10_000;

/** The ports being started again, so a second click on the link starts nothing twice. */
const starting = new Set<number>();

const openPage = (url: string): void => void window.open(url, "_blank", "noopener,noreferrer");

/** Opens `url`, an address on this computer, when a server answers there or the check itself fails; else says it is stopped. */
export async function openLocalPage(url: string, session: LinkSession): Promise<void> {
	if (starting.has(portOf(url))) return;
	const { answers } = await getJson<LocalPage>(`/api/local-page?${new URLSearchParams({ url })}`, AbortSignal.timeout(CHECK_TIMEOUT_MS)).catch(() => ({ answers: true }));
	if (answers) return openPage(url);
	const { host } = new URL(url);
	const id = `local-page:${host}`;
	const title = `Nothing answers at ${host}`;
	if ("advice" in session) {
		toasts({ id, title, description: session.advice, duration: OFFER_MS, action: undefined });
		return;
	}
	toasts({
		id,
		title,
		description: "Its server has stopped.",
		duration: OFFER_MS,
		action: {
			label: "Start again",
			dismiss: false,
			onAction: () => {
				toasts.dismiss(id);
				void startAgain(url, session);
			},
		},
	});
}

/** Starts the server of `url` again and opens the page, or asks the session to when the dashboard cannot; a toast says which. */
async function startAgain(url: string, { view, request }: Extract<LinkSession, { view: LiveView }>): Promise<void> {
	const port = portOf(url);
	if (starting.has(port)) return;
	starting.add(port);
	const { host } = new URL(url);
	const toast = loadingToast({ title: `Starting the server at ${host}` });
	try {
		const answer = await startServer(view, request, url);
		if ("fallback" in answer) {
			settleToast(toast, { title: "Asked the session to start it again", description: "Click the link again once the session says it runs." });
			return;
		}
		openPage(url);
		// A browser may block a page opened several seconds after the click.
		settleToast(toast, { title: `Started ${answer.started.command}`, description: "If the page did not open, click the link again." });
	} catch (error) {
		settleToast(toast, { title: `Cannot start the server at ${host}`, description: errorText(error) });
	} finally {
		starting.delete(port);
	}
}
