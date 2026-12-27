/**
 * Settings › Sync: what carries between machines through a Git repository of the user's, and what never does.
 * The registry is data, so the server, the page, and the docs read one list.
 */
import { arrayOf, fields, type Guard, isNumber, isObject, isString, nullable, oneOf, optional, type Parsed, tagged } from "../json";
import { parseRemote } from "./github";

export const SYNC_ITEM_IDS = ["omp-config", "omp-agents-md", "omp-append-system", "omp-skills", "omp-rules", "omp-agents", "omp-commands", "omp-extensions", "source-control", "preferences", "workspaces", "routines", "projects", "project-memory", "design-guides"] as const;
export type SyncItemId = (typeof SYNC_ITEM_IDS)[number];
export const isSyncItemId = oneOf(SYNC_ITEM_IDS);

/** A store the server holds, which sync reads and writes through its `SyncStore` rather than as a file. */
export type SyncStoreId = "source-control" | "preferences" | "workspaces" | "routines" | "projects";

/** Where an item lives on this machine: a file or a directory under omp's agent directory, a store the server holds, or each repository's project memory or design guide. */
export type SyncSource = { kind: "omp-file"; path: string } | { kind: "omp-tree"; path: string } | { kind: "store"; store: SyncStoreId } | { kind: "project-memory" } | { kind: "design-guides" };

export interface SyncItem {
	id: SyncItemId;
	label: string;
	detail: string;
	/** Its file, or the directory of its files, in the sync repository. */
	path: string;
	source: SyncSource;
	/** Whether both sides' changes merge entry by entry, as a JSON object's keys and a list's entries, before they conflict. */
	json: boolean;
}

/** What syncs, unless the user leaves an item out. */
export const SYNC_ITEMS: readonly SyncItem[] = [
	{ id: "omp-config", label: "omp settings", detail: "~/.omp/agent/config.yml", path: "omp/config.yml", source: { kind: "omp-file", path: "config.yml" }, json: false },
	{ id: "omp-agents-md", label: "Your AGENTS.md", detail: "~/.omp/agent/AGENTS.md", path: "omp/AGENTS.md", source: { kind: "omp-file", path: "AGENTS.md" }, json: false },
	{ id: "omp-append-system", label: "Appended system prompt", detail: "~/.omp/agent/APPEND_SYSTEM.md", path: "omp/APPEND_SYSTEM.md", source: { kind: "omp-file", path: "APPEND_SYSTEM.md" }, json: false },
	{ id: "omp-skills", label: "Skills", detail: "~/.omp/agent/skills", path: "omp/skills", source: { kind: "omp-tree", path: "skills" }, json: false },
	{ id: "omp-rules", label: "Rules", detail: "~/.omp/agent/rules", path: "omp/rules", source: { kind: "omp-tree", path: "rules" }, json: false },
	{ id: "omp-agents", label: "Custom agents", detail: "~/.omp/agent/agents", path: "omp/agents", source: { kind: "omp-tree", path: "agents" }, json: false },
	{ id: "omp-commands", label: "Commands", detail: "~/.omp/agent/commands", path: "omp/commands", source: { kind: "omp-tree", path: "commands" }, json: false },
	{ id: "omp-extensions", label: "Extensions", detail: "~/.omp/agent/extensions", path: "omp/extensions", source: { kind: "omp-tree", path: "extensions" }, json: false },
	{
		id: "source-control",
		label: "Source control settings",
		detail: "Automatic pulls, each repository's choice, and the cleanup after a merge",
		path: "dashboard/source-control.json",
		source: { kind: "store", store: "source-control" },
		json: true,
	},
	{
		id: "preferences",
		label: "Preferences",
		detail: "Theme, what transcripts hide, sidebar tabs, notifications, merge method, diff view, and the idle stop",
		path: "dashboard/preferences.json",
		source: { kind: "store", store: "preferences" },
		json: true,
	},
	{ id: "workspaces", label: "Workspaces", detail: "The directories Settings › Workspaces added and hid", path: "dashboard/workspaces.json", source: { kind: "store", store: "workspaces" }, json: true },
	{ id: "routines", label: "Routines", detail: "Each routine's name, Workspace, schedules, triggers, task, model, and the computer that runs it, without its runs", path: "dashboard/routines.json", source: { kind: "store", store: "routines" }, json: true },
	{
		id: "projects",
		label: "Projects",
		detail: "Each project's name, goal, decisions, archive, and plan, without its sessions or log",
		path: "dashboard/projects.json",
		source: { kind: "store", store: "projects" },
		json: true,
	},
	{
		id: "project-memory",
		label: "Project memory",
		detail: "What agents remember about each GitHub repository, on every machine that has it",
		path: "memory",
		source: { kind: "project-memory" },
		json: true,
	},
	{
		id: "design-guides",
		label: "Design guides",
		detail: "Each GitHub repository's guide, sources, and accepted and rejected screens, on every machine that has it",
		path: "design",
		source: { kind: "design-guides" },
		json: false,
	},
];

/**
 * What never syncs, even inside a synced directory or when the remote holds it, matched against paths in the sync repository.
 * Most never get read at all, since no item names them; the list still guards against an item that would.
 */
export const NEVER_SYNCED: readonly { what: string; pattern: RegExp }[] = [
	{ what: "Databases, such as omp's credentials and session index in agent.db", pattern: /(^|\/)[^/]*\.db(-shm|-wal|-journal)?$/ },
	{ what: "omp's MCP servers, which can hold OAuth client secrets, and its secrets: mcp.json, secrets.yml, secret-placeholder.key", pattern: /^omp\/(mcp\.json|secrets\.ya?ml|secret-placeholder\.key)$/ },
	{ what: "Key and credential files, such as .env, *.pem, *.key, id_rsa, and auth.json", pattern: /(^|\/)(\.env[^/]*|[^/]*\.(pem|key|p12|pfx)|id_(rsa|dsa|ecdsa|ed25519)[^/]*|credentials[^/]*|auth\.json|\.netrc|\.npmrc)$/i },
	{ what: "omp's session files", pattern: /^omp\/sessions(\/|$)/ },
	{ what: "Lock files", pattern: /\.lock$/ },
	{ what: "The dashboard's access token, interrupted sessions, queued merges, and the lock between servers", pattern: /^dashboard\/(token|interrupted\.json|merges\.json|server\.lock|sessions(\/|$))/ },
	{ what: "Repositories and installed packages inside a synced directory", pattern: /(^|\/)(\.git|node_modules)(\/|$)/ },
	{ what: "Finder metadata", pattern: /(^|\/)\.DS_Store$/ },
];

export const neverSynced = (path: string): boolean => NEVER_SYNCED.some(rule => rule.pattern.test(path));

/** Kept in `settings-sync.json` beside the access token. */
export interface SyncSettings {
	/** The Git remote's address, `""` before the user names one. */
	remote: string;
	branch: string;
	excluded: SyncItemId[];
}

export const DEFAULT_SYNC_SETTINGS: SyncSettings = { remote: "", branch: "main", excluded: [] };

/** Which side's version a conflicting file keeps. */
export type SyncSide = "local" | "remote";
export const isSyncSide = oneOf<SyncSide>(["local", "remote"]);

/** A file this machine left out of a sync, and why. */
export interface SyncSkip {
	path: string;
	reason: "link" | "binary" | "large" | "credential";
}

/** A file both sides changed differently since the last sync, with each side's text, `null` where it was deleted. */
export interface SyncConflict {
	path: string;
	item: SyncItemId;
	local: string | null;
	remote: string | null;
}

/**
 * What the last sync did: the files it changed here (`received`) and on the remote (`sent`), and which of both it
 * `deleted`, absent from an outcome an older version saved. One that ran on its own is
 * `held` when it would have deleted more than {@link MAX_AUTO_DELETES} files, `deletes`, from the remote; it changed nothing.
 */
export type SyncOutcome =
	| { kind: "synced"; at: number; received: string[]; sent: string[]; deleted?: string[]; skipped: SyncSkip[] }
	| { kind: "conflict"; at: number; conflicts: SyncConflict[]; skipped: SyncSkip[] }
	| { kind: "held"; at: number; deletes: string[] }
	| { kind: "failed"; at: number; error: string };

/** How often a sync runs on its own, once the user ran the first one. */
export const AUTO_SYNC_MINUTES = 10;

/** The most files a sync that runs on its own deletes from the remote, and so from every other machine: an emptied or unreadable directory here must not empty theirs. */
export const MAX_AUTO_DELETES = 20;

/** Why sync waits on the user: conflicting files to choose a side for, a sync held for its many deletions, or syncs that keep failing. */
export type SyncProblem = { problem: "conflict"; paths: string[] } | { problem: "held"; deletes: number } | { problem: "failed"; error: string };

/** `GET /api/sync`. */
export interface SyncAnswer {
	settings: SyncSettings;
	last: SyncOutcome | null;
}

const BRANCH = /^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*@\{)[A-Za-z0-9._/-]+(?<![./])$/;

/**
 * The settings `value` names, or why not. The remote is any address git takes, without a password in it: sync uses this
 * machine's git credentials. An address that starts with `-` would read as an option.
 */
export function parseSyncSettings(value: unknown): Parsed<SyncSettings, { error: string }> {
	if (!isObject(value) || typeof value.remote !== "string" || typeof value.branch !== "string" || !Array.isArray(value.excluded)) return { error: "Expected { remote, branch, excluded }" };
	const remote = value.remote.trim();
	const branch = value.branch.trim();
	if (remote.startsWith("-") || /\s/.test(remote)) return { error: "That is not a Git remote address" };
	if (/^[a-z][a-z0-9+.-]*:\/\/[^/@]*:[^/@]*@/i.test(remote)) return { error: "Leave the password out of the address; sync uses this machine's git credentials" };
	if (!BRANCH.test(branch)) return { error: "That is not a branch name" };
	if (!value.excluded.every(isSyncItemId)) return { error: "Unknown sync item" };
	return { ok: { remote, branch, excluded: SYNC_ITEM_IDS.filter(id => (value.excluded as unknown[]).includes(id)) } };
}

/** The repository **Create private repository on GitHub** offers, under the signed-in account. */
export const DEFAULT_SYNC_REPO = "omp-settings";

/** Git's words for a remote repository that does not exist, or that this machine may not see. */
export const MISSING_REPOSITORY = /Repository not found|does not appear to be a git repository/i;

/** The `owner/name` of the GitHub repository `remote` names, when `error`, a failed sync's, says it does not exist; `null` otherwise. */
export const missingGithubRepo = (remote: string, error: string): string | null => {
	const repo = MISSING_REPOSITORY.test(error) ? parseRemote(remote) : null;
	return repo && `${repo.owner}/${repo.repo}`;
};

const isSkip: Guard<SyncSkip> = fields<SyncSkip>({ path: isString, reason: oneOf(["link", "binary", "large", "credential"] as const) });
const isConflict: Guard<SyncConflict> = fields<SyncConflict>({ path: isString, item: isSyncItemId, local: nullable(isString), remote: nullable(isString) });

export const isSyncOutcome: Guard<SyncOutcome> = tagged<SyncOutcome, "kind">("kind", {
	synced: { at: isNumber, received: arrayOf(isString), sent: arrayOf(isString), deleted: optional(arrayOf(isString)), skipped: arrayOf(isSkip) },
	conflict: { at: isNumber, conflicts: arrayOf(isConflict), skipped: arrayOf(isSkip) },
	held: { at: isNumber, deletes: arrayOf(isString) },
	failed: { at: isNumber, error: isString },
});
