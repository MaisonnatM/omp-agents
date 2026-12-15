/** Settings › Machines as the page sees it: each machine's name, address, whether the server reaches it, and what it says of itself, never its key. */
import { isObject } from "../json";
import type { Workspace } from "./workspaces";

/** Whether this computer's server reaches a machine: not checked yet, reached and on the same build, unreachable since `lastSeenAt`, or reached on another build. */
export type MachineState = { kind: "checking" } | { kind: "online" } | { kind: "offline"; lastSeenAt: string | null } | { kind: "needs-update" };

/** The operating system a machine's server runs on, which picks its icon and its install commands. */
export type MachineOs = "mac" | "windows" | "linux";

/** The command-line tools a machine's facts check, in the order Settings › Machines lists them. */
export const MACHINE_TOOLS = ["git", "gh", "bun", "node", "python", "tailscale"] as const;
export type MachineTool = (typeof MACHINE_TOOLS)[number];

/** One tool on a machine: the version its `--version` printed, `""` when it printed none, `null` when it is not installed. */
export interface ToolFact {
	tool: MachineTool;
	version: string | null;
}

/** What a server says of the computer it runs on, at {@link SYSTEM_FACTS_PATH}: its system, its omp version, and each of {@link MACHINE_TOOLS}. */
export interface MachineFacts {
	os: MachineOs;
	ompVersion: string;
	tools: ToolFact[];
}

/** The route each server answers with its own {@link MachineFacts}; the laptop's link reads a machine's there each time it connects. */
export const SYSTEM_FACTS_PATH = "/api/system/facts";

/** The command that installs each tool on each system, which Settings › Machines shows beside a tool a machine lacks. */
const INSTALL_COMMANDS: Record<MachineOs, Record<MachineTool, string>> = {
	mac: {
		git: "xcode-select --install",
		gh: "brew install gh",
		bun: "curl -fsSL https://bun.sh/install | bash",
		node: "brew install node",
		python: "brew install python",
		tailscale: "brew install --cask tailscale",
	},
	windows: {
		git: "winget install --id Git.Git -e",
		gh: "winget install --id GitHub.cli -e",
		bun: 'powershell -c "irm bun.sh/install.ps1 | iex"',
		node: "winget install --id OpenJS.NodeJS.LTS -e",
		python: "winget install --id Python.Python.3.13 -e",
		tailscale: "winget install --id Tailscale.Tailscale -e",
	},
	linux: {
		git: "sudo apt install git",
		gh: "sudo apt install gh",
		bun: "curl -fsSL https://bun.sh/install | bash",
		node: "sudo apt install nodejs",
		python: "sudo apt install python3",
		tailscale: "curl -fsSL https://tailscale.com/install.sh | sh",
	},
};

export const installCommand = (os: MachineOs, tool: MachineTool): string => INSTALL_COMMANDS[os][tool];

const isMachineOs = (value: unknown): value is MachineOs => value === "mac" || value === "windows" || value === "linux";

/** `value` as a machine's facts, every field checked and nothing else kept, each of {@link MACHINE_TOOLS} once in order; `null` when it is not. */
export function parseMachineFacts(value: unknown): MachineFacts | null {
	if (!isObject(value)) return null;
	const { os, ompVersion, tools } = value;
	if (!isMachineOs(os) || typeof ompVersion !== "string" || !Array.isArray(tools)) return null;
	const versions = new Map<unknown, unknown>(tools.map((entry: unknown) => (isObject(entry) ? [entry.tool, entry.version] : [null, null])));
	const parsed: ToolFact[] = [];
	for (const tool of MACHINE_TOOLS) {
		const version = versions.get(tool);
		if (version !== null && typeof version !== "string") return null;
		parsed.push({ tool, version });
	}
	return { os, ompVersion, tools: parsed };
}

/** One machine as `GET /api/machines` answers it. */
export interface MachineView {
	id: string;
	name: string;
	/** `https://<tailnet dns name>`. */
	url: string;
	state: MachineState;
	/** What the machine said of itself the last time it connected on this build; `null` before it did. */
	facts: MachineFacts | null;
	/** The directories a new session on it may start in, its own paths: the workspaces it lists, then those its sessions run in. */
	workspaces: Workspace[];
}

/** What `PUT /api/machines` changes: pair with a machine from its Phone access pairing link, rename one, or forget one. */
export type MachineChange = { op: "add"; link: string; name: string } | { op: "rename"; id: string; name: string } | { op: "remove"; id: string };

/** What a page and the relay say of a machine that left the list. */
export const MACHINE_GONE = "That machine is not in Settings › Machines any more.";

/** Why nothing goes to machine `name` in `state` now: offline, not reached yet, or on another build; `null` while it is online. */
export function machineRefusal(name: string, state: MachineState): string | null {
	switch (state.kind) {
		case "online":
			return null;
		case "checking":
		case "offline":
			return `${name} is offline`;
		case "needs-update":
			return `${name} runs another build of omp-agents; update it to open its sessions`;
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

/** The laptop route that trusts a paired machine's project code, as its own `PUT /api/project-trust` would: `{ machine, change }`. */
export const MACHINE_TRUST_PATH = "/api/machine-trust";

/** The laptop route that reads a paired machine's own {@link DIRECTORIES_PATH} listing, for a new session's directory picker on it. */
export const MACHINE_DIRECTORIES_PATH = "/api/machine-directories";

/** The address on this computer of machine `machineId`'s directory listing of `path`, its own path, `~` for its home. */
export const machineDirectoriesUrl = (machineId: string, path: string): string => `${MACHINE_DIRECTORIES_PATH}?${new URLSearchParams({ machine: machineId, path })}`;

/** The laptop route that adds or creates a workspace on a paired machine, as its own `PUT /api/workspaces` would: `{ machine, change: { op: "add", cwd, create? } }`. */
export const MACHINE_WORKSPACES_PATH = "/api/machine-workspaces";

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
