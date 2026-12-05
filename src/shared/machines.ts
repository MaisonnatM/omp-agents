/** Settings › Machines as the page sees it: each machine's name, address, and whether the server reaches it, never its key. */

/** Whether this computer's server reaches a machine: not checked yet, reached and on the same build, unreachable since `lastSeenAt`, or reached on another build. */
export type MachineState = { kind: "checking" } | { kind: "online" } | { kind: "offline"; lastSeenAt: string | null } | { kind: "needs-update" };

/** One machine as `GET /api/machines` answers it. */
export interface MachineView {
	id: string;
	name: string;
	/** `https://<tailnet dns name>`. */
	url: string;
	state: MachineState;
}

/** What `PUT /api/machines` changes: pair with a machine from its Phone access pairing link, rename one, or forget one. */
export type MachineChange = { op: "add"; link: string; name: string } | { op: "rename"; id: string; name: string } | { op: "remove"; id: string };

/** The longest machine name. */
export const MACHINE_NAME_MAX = 60;

/** The address and the one-time code of a Phone access pairing link, `https://<dns>/#pair=<code>`; `null` when `text` is not one. */
export function parsePairingLink(text: string): { url: string; code: string } | null {
	let link: URL;
	try {
		link = new URL(text.trim());
	} catch {
		return null;
	}
	const code = link.hash.match(/^#pair=([A-Za-z0-9_-]{16,128})$/)?.[1];
	if (link.protocol !== "https:" || !code || link.username || link.password) return null;
	return { url: link.origin, code };
}
