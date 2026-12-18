import { mkdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { portFromEnv } from "./server/address";
import { displayPathIn, GENERAL_DISPLAY, type Workspace } from "./shared/workspaces";
import { SERVER_LOCK } from "../templates/omp/agent/extensions/ship/status-source";
import { nativePath } from "./shared/any-path";

export const HOME = homedir();

/** The General workspace's directory, `~/code`, where a session outside every repository can reach them all; {@link GENERAL_DISPLAY} as the page shows it. */
export const GENERAL_DIR = join(HOME, GENERAL_DISPLAY.slice("~/".length));

/** The dashboard's settings and lists: `$XDG_CONFIG_HOME/omp-agents`, else `~/.config/omp-agents`. */
export const configDir = join(process.env.XDG_CONFIG_HOME || join(HOME, ".config"), "omp-agents");
/** Files the dashboard keeps that the file dialog may open, unlike {@link configDir}: `$XDG_DATA_HOME/omp-agents`, else `~/.local/share/omp-agents`. */
export const dataDir = join(process.env.XDG_DATA_HOME || join(HOME, ".local", "share"), "omp-agents");

/** Where the dashboard keeps its access token: `$XDG_CONFIG_HOME/omp-agents/token`, else `~/.config/omp-agents/token`. */
export const tokenFile = join(configDir, "token");

/** The token a program outside the dashboard sends to `POST /api/program-status` to report its status, beside {@link tokenFile}; delete it and restart to rotate it. */
export const programStatusTokenFile = join(configDir, "program-status-token");

/**
 * Phone access: whether it is on, the tailnet address it serves, and the paired phones' token hashes, beside {@link tokenFile}.
 * Mode 0600, since it names every phone that can reach the dashboard.
 */
export const phoneAccessFile = join(configDir, "phone-access.json");
/**
 * Settings › Machines: the other computers this one paired with through their Phone access, each with the device key it got, beside {@link tokenFile}.
 * Mode 0600, since its keys drive every session on those machines; a machine file settings sync never carries.
 */
export const machinesFile = join(configDir, "machines.json");

/** The sessions this dashboard started that stopped without End session, beside {@link tokenFile}. */
export const interruptedFile = join(configDir, "interrupted.json");
/** The Daily harness loop's failure ledger, which only `scripts/harness-ledger.ts` writes, beside {@link tokenFile}. */
export const harnessLedgerFile = join(configDir, "harness-ledger.json");
/** The worktrees that ending sessions removed, by session id, which a resume adds back, beside {@link tokenFile}. */
export const endedWorktreesFile = join(configDir, "ended-worktrees.json");
/** Why the dashboard ended each session, by session id, which a past session's header shows, beside {@link tokenFile}. */
export const sessionEndsFile = join(configDir, "session-ends.json");
/** The terminal sessions the dashboard could only watch, which the past list leaves out, beside {@link tokenFile}. */
export const watchedSessionsFile = join(configDir, "watched-sessions.json");
/** Active explicit task owners shared by every dashboard port, beside {@link tokenFile}. */
export const taskClaimsFile = join(configDir, "task-claims.json");
/**
 * Where the keepers of the sessions the server on `PORT` started listen, a Unix socket and a log each, beside {@link tokenFile}.
 * One directory per port, so a server on another port, such as a smoke run, never takes over this one's sessions.
 */
export const keepersDir = join(configDir, "sessions", String(portFromEnv()));
/** The turns this port's server's sessions ended that no page read yet: one file per port, as {@link keepersDir}, since instance ids are each server's own. */
export const unreadFile = join(configDir, "unread", `${portFromEnv()}.json`);

/** Where omp's `end_session` tool asks the server to end a session, one `<session id>.json` each, beside {@link tokenFile}. */
export const sessionEndInboxDir = join(configDir, "end-inbox");
/** The routines, their runs, and the pull request heads their sessions took, beside {@link tokenFile}. */
export const routinesFile = join(configDir, "routines.json");
/** The id Settings sync gives this computer, so a routine another computer runs names it apart from this one, beside {@link tokenFile}. */
export const machineFile = join(configDir, "machine.json");
/**
 * Where this port's private sessions keep everything omp writes for them, one `<instance id>` directory each, as {@link keepersDir} is per port.
 * A directory's presence is the only record that its session is private; deleting it, last, is what deletes the session.
 */
export const privateSessionsDir = join(dataDir, "private-sessions", String(portFromEnv()));
/** The messages and session starts that wait for their time, beside {@link tokenFile}. */
export const scheduledFile = join(configDir, "scheduled.json");
/** The pull requests sessions watch through `watch_pull_request`, with what each last saw, beside {@link tokenFile}. */
export const pullRequestWatchesFile = join(configDir, "pull-request-watches.json");
/** The directories Settings → Workspaces added and hid, beside {@link tokenFile}. */
export const workspacesFile = join(configDir, "workspaces.json");
/** Where an older version kept the {@link workspacesFile} list, beside {@link tokenFile}; the server moves it at startup. */
export const oldWorkspacesFile = join(configDir, "projects.json");
/** The project code the user trusted, by project, with the hash of each piece as it was trusted, beside {@link tokenFile}. */
export const projectTrustFile = join(configDir, "project-trust.json");
/** The sessions the sidebar pins, beside {@link tokenFile}. */
export const pinsFile = join(configDir, "pins.json");
/** The sessions repair actions started, which the sidebar lists under **Repairs** until they need you. */
export const repairsFile = join(configDir, "repairs.json");
/** Each thread's link to the reply it started on, beside {@link tokenFile}. */
export const threadsFile = join(configDir, "threads.json");
/** The page's preferences that follow the user to every machine, beside {@link tokenFile}. */
export const preferencesFile = join(configDir, "preferences.json");
/** When the idle stop ends a session's processes, beside {@link tokenFile}. */
export const processesFile = join(configDir, "processes.json");
/** The Resources page's history, one JSON Lines file per day, beside {@link tokenFile}; only the owner server writes it. */
export const resourcesDir = join(configDir, "resources");
/** The model profiles Settings › Models saved, beside {@link tokenFile}; omp's own `config.yml` never holds them. */
export const modelProfilesFile = join(configDir, "model-profiles.json");
/** The fallback lists the composer's Extra usage switch parked, beside {@link tokenFile}. */
export const extraUsageFile = join(configDir, "extra-usage.json");
/** The notices the bell's user saw or cleared, beside {@link tokenFile}. */
export const noticesFile = join(configDir, "notices.json");
/** The source control settings: automatic pulls of the workspaces' default branches, and the cleanup after a merge, beside {@link tokenFile}. */
export const sourceControlFile = join(configDir, "source-control.json");
/** The merges that wait until GitHub allows them, beside {@link tokenFile}. */
export const mergesFile = join(configDir, "merges.json");
/** The pull requests the merge queue merged at a head pushed after the merge was queued, beside {@link mergesFile}. */
export const mergedNewerHeadsFile = join(configDir, "merged-newer-heads.json");
/** The repositories with **Keep rebased** on, and each rebase of it that stopped, beside {@link tokenFile}. */
export const keepRebasedFile = join(configDir, "keep-rebased.json");
/** The ids of the built-in routines the dashboard added once, so one you delete stays deleted, beside {@link tokenFile}. */
export const builtInRoutinesFile = join(configDir, "built-in-routines.json");
/** The review drafts that Review sessions wrote for the user to post, and which session reviews which pull request, beside {@link tokenFile}. */
export const reviewDraftsFile = join(configDir, "review-drafts.json");
/** Settings sync's remote, branch, left-out items, and last outcome, beside {@link tokenFile}. */
export const settingsSyncFile = join(configDir, "settings-sync.json");
/** The bare Git repository settings sync fetches into and commits from, in the dashboard's data directory. */
export const settingsSyncRepo = join(dataDir, "settings-sync.git");
/** The page's activity events, which Settings › Activity reports, in the dashboard's data directory; a machine file settings sync never carries. */
export const activityDb = join(dataDir, "activity.db");
/** Where each saved session's transcript was read to, and what that read found, so a server that starts reads only what the transcripts gained since; in the dashboard's data directory, and safe to delete. */
export const foldCheckpointsDb = join(dataDir, "fold-checkpoints.db");
/** Names the server that runs routines and applies the file inboxes, which servers side by side share, beside {@link tokenFile}; ship sessions find the dashboard's port in it. */
export const serverLockFile = join(configDir, SERVER_LOCK);

/** `path` with a leading `~` or `~/` read as the home directory; any other path unchanged. */
export const expandHome = (path: string): string => (path === "~" || path.startsWith("~/") || (process.platform === "win32" && path.startsWith("~\\")) ? join(HOME, path.slice(1)) : path);

/** `path` with the home directory shortened to `~`. */
export const displayPath = (path: string): string => displayPathIn(path, HOME);

/** Directory `cwd` as the page shows a workspace, with its {@link displayPath}. */
export const workspaceFor = (cwd: string): Workspace => ({ cwd, cwdDisplay: displayPath(cwd) });

/** The absolute path `input` names (absolute, `~`-relative, or relative to the home directory), without checking that it exists. */
export const absoluteDir = (input: string): string => nativePath(resolve(HOME, expandHome(input.trim())));

/** {@link directoryOf} after creating the directory `input` names, with any parent it lacks; `null` when it cannot be one. */
export async function createdDirectoryOf(input: string): Promise<string | null> {
	await mkdir(absoluteDir(input), { recursive: true }).catch(() => undefined);
	return directoryOf(input);
}

/** The directory `input` names, as {@link absoluteDir} reads it, or `null` when it is not one; stats without blocking the event loop. */
export async function directoryOf(input: string): Promise<string | null> {
	const cwd = absoluteDir(input);
	const found = await stat(cwd).catch(() => null);
	return found?.isDirectory() ? cwd : null;
}
