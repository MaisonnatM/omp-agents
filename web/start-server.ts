/** Starting a live session's dev server: the dashboard starts it itself when it can tell how, else it asks the session to. */
import { portOf } from "../src/shared/desktop-bridge";
import type { DevServerStart } from "../src/shared/processes";
import type { LiveView } from "../src/shared/sessions";
import { writeStartServer } from "./reads";
import type { Dashboard } from "./use-dashboard";

/** What the session is sent when the dashboard cannot start its dev server: a long-lived server the session owns, so its port joins the Browser's candidates. */
const START_PROMPT =
	"Start this project's dev server as a background job in the worktree you work in (a bash command ending in &, with timeout: 0 and a notify matching its ready line), on a free port, so the Browser can show it. If it talks to a local server of this project, such as its API, start that one from this worktree as a background job too, on its own free port, and point the dev server at it rather than at the default port, which another checkout may serve. Reply with each address.";

/** What the session is sent when the dashboard cannot start the server of `url`, a page that stopped answering. */
const restartPrompt = (url: string): string =>
	`The server you had at ${url} no longer answers. Start that same server again as a background job (a bash command ending in &, with timeout: 0 and a notify matching its ready line), on port ${portOf(url)}, so the address works again. Reply with the address once it answers.`;

/**
 * Starts `view`'s dev server, on a free port, or on the port of `page`, an address on this computer that stopped
 * answering. When the dashboard cannot tell how, or its start fails, it asks the session instead, and answers why.
 */
export async function startServer(view: LiveView, request: Dashboard["request"], page?: string): Promise<DevServerStart> {
	const answer = await writeStartServer({ instanceId: view.instanceId, ...(page !== undefined && { port: portOf(page) }) });
	if ("fallback" in answer) {
		const prompt = page === undefined ? START_PROMPT : restartPrompt(page);
		await request({ t: "prompt", view, text: `${prompt}\n\nStarting it directly failed: ${answer.fallback}`, images: [], delivery: "followUp" });
	}
	return answer;
}
