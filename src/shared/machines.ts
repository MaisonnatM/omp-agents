/** Settings › Machines as the page sees it: each machine's name, address, and whether the server reaches it, never its key. */
import type { Workspace } from "./workspaces";

/** Whether this computer's server reaches a machine: not checked yet, reached and on the same frame protocol, unreachable since `lastSeenAt`, or reached on another one. */
export type MachineState = { kind: "checking" } | { kind: "online" } | { kind: "offline"; lastSeenAt: string | null } | { kind: "needs-update" };

/** One machine as `GET /api/machines` answers it. */
export interface MachineView {
	id: string;
	name: string;
	/** `https://<tailnet dns name>`. */
	url: string;
	state: MachineState;
	/** The directories a new session on it may start in, its own paths: the workspaces it lists, then those its sessions run in. */
	workspaces: Workspace[];
}

/** What `PUT /api/machines` changes: pair with a machine from its Phone access pairing link, rename one, or forget one. */
export type MachineChange = { op: "add"; link: string; name: string } | { op: "rename"; id: string; name: string } | { op: "remove"; id: string };

/** What a page and the relay say of a machine that left the list. */
export const MACHINE_GONE = "That machine is not in Settings › Machines any more.";

/** Why nothing goes to machine `name` in `state` now: offline, not reached yet, or on another frame protocol; `null` while it is online. */
export function machineRefusal(name: string, state: MachineState): string | null {
	switch (state.kind) {
		case "online":
			return null;
		case "checking":
		case "offline":
			return `${name} is offline`;
		case "needs-update":
			return `${name} runs an incompatible version of omp-agents; update it to open its sessions`;
		default: {
			const never: never = state;
			return never;
		}
	}
}

/** What joins a machine's id to one of its sessions' `instanceId`s; a machine id never holds it. */
const REMOTE_ID_JOIN = "~";

/** The id a page knows a remote session by: `<machine id>~<instanceId>`. */
export const remoteId = (machineId: string, instanceId: string): string => `${machineId}${REMOTE_ID_JOIN}${instanceId}`;

/** The machine and the remote's own `instanceId` of a {@link remoteId}; `null` for this computer's own session. */
export function splitRemoteId(id: string): { machineId: string; instanceId: string } | null {
	const at = id.indexOf(REMOTE_ID_JOIN);
	return at > 0 && at < id.length - 1 ? { machineId: id.slice(0, at), instanceId: id.slice(at + 1) } : null;
}

/** The laptop route that serves a paired machine's transcript images: it fetches `url` from that machine with this computer's media key, so the page never talks to the machine. */
export const MACHINE_MEDIA_PATH = "/api/machine-media";

/** The address on this computer of `url`, a machine's own `/api/image?…` or `/api/media?…`, through {@link MACHINE_MEDIA_PATH}. */
export const machineMediaUrl = (machineId: string, url: string): string => `${MACHINE_MEDIA_PATH}?${new URLSearchParams({ machine: machineId, url })}`;

/** Whether `url` is an address of a machine's own media that {@link MACHINE_MEDIA_PATH} fetches: `/api/image?…` or `/api/media?…`. */
export const isMachineMediaUrl = (url: string): boolean => /^\/api\/(?:image|media)\?/.test(url);

/** The laptop route that reads a paired machine's model list or model roles for a new session's draft in its directory `cwd`. */
export const MACHINE_MODELS_PATH = "/api/machine-models";

/** The address on this computer of machine `machineId`'s `/api/models/<which>?cwd=`, through {@link MACHINE_MODELS_PATH}. */
export const machineModelsUrl = (machineId: string, which: "connected" | "roles", cwd: string): string => `${MACHINE_MODELS_PATH}?${new URLSearchParams({ machine: machineId, which, cwd })}`;

/** The laptop route that reads a paired machine's projects, plans included, from its own `GET /api/projects`: `?machine=`; a `PUT` of `{ machine, change }` changes one there. */
export const MACHINE_PROJECTS_PATH = "/api/machine-projects";

/** The address on this computer of machine `machineId`'s project list, through {@link MACHINE_PROJECTS_PATH}. */
export const machineProjectsUrl = (machineId: string): string => `${MACHINE_PROJECTS_PATH}?${new URLSearchParams({ machine: machineId })}`;

/** The laptop route that trusts a paired machine's project code, as its own `PUT /api/project-trust` would: `{ machine, change }`. */
export const MACHINE_TRUST_PATH = "/api/machine-trust";

/** The laptop route that runs **Update dashboard** on a paired machine, as its own `PUT /api/dashboard/update` would: `{ machine }`, answering its `DashboardUpdateOutcome`. */
export const MACHINE_UPDATE_PATH = "/api/machine-update";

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
