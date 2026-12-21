/** The messages the dashboard socket carries between the server and the page. */
import type { Routine, RoutineChange } from "../routines";
import type { ActivityEvent } from "./activity-event";
import type { DictationEvent } from "./dictation";
import type { BackgroundJob } from "./jobs";
import type { ModelEntry, ModelOption, PlanUsage } from "./models";
import type { NewerHeadMerge, QueuedMerge } from "./merge-queue";
import type { ProgramRecord } from "./program-status";
import type { Notice, NoticeOp } from "./notices";
import type { PinChange } from "./pins";
import type { PagePreferences, PreferenceChange } from "./preferences";
import type { TrustAsk, TrustedProject } from "./project-trust";
import type { ReviewDraft, ReviewDraftEdit } from "./review-drafts";
import type { ScheduledChange, ScheduledSend } from "./scheduled";
import type { ContextAction, GoalChange } from "./session-controls";
import type { CompletionItem, CompletionScope, Delivery, LiveView, MessageQueue, PastSession, PromptImage, RosterHost, StartRequest, StartResult, UserAnswer, View, WithdrawnMessage } from "./sessions";
import type { ModuleChanges, ModuleValues, StoredModuleId } from "../modules";
import type { AgentMedia, AgentSource, ChangedFile, Item } from "./transcript";
import type { Turn } from "./trajectory";
import type { ThreadSummary } from "./threads";
import { displayPathIn, type Workspace, type WorkspaceList } from "./workspaces";

/**
 * Streamed text added to an assistant or thinking item: `text` goes after its first `from` characters. The page
 * ignores one whose `from` is not its item's text length; the item's next full copy, at the latest when it ends, mends it.
 */
export interface TextAppend {
	id: string;
	from: number;
	text: string;
}

/** A past session as the `past` message carries it: without its `cwdDisplay`, and with its workspace as a directory, since both repeat paths the row holds. */
export type PastWire = Omit<PastSession, "cwdDisplay" | "workspace"> & { workspace: string | null };

/** `session` as the `past` message carries it. */
export function pastWire({ cwdDisplay: _shown, workspace, ...row }: PastSession): PastWire {
	return { ...row, workspace: workspace?.cwd ?? null };
}

/** The past session `row` carries, its paths shown from the server's home directory `home` as the server shows them. */
export function pastOfWire({ workspace, ...row }: PastWire, home: string): PastSession {
	return { ...row, cwdDisplay: displayPathIn(row.cwd, home), workspace: workspace === null ? null : { cwd: workspace, cwdDisplay: displayPathIn(workspace, home) } };
}

/** The shape of the frames a server sends: bump it whenever a frame changes shape, so a machine on another one shows Needs update instead of relaying frames its pages misread. */
export const FRAME_PROTOCOL = 1;

export type ServerMsg =
	/** The page build this server serves, first on every socket: a page another server built, before a restart, reloads. `protocol` is {@link FRAME_PROTOCOL}: another server links to this one as a machine only on the same one. */
	| { t: "build"; id: string; protocol: number }
	/** `reset` replaces the roster with `hosts`; otherwise `hosts` replace or join by `instanceId` and `removed` leave. `error` is why the registry could not be listed, and comes with every message. */
	| { t: "roster"; reset: boolean; hosts: RosterHost[]; removed: string[]; error: string | null }
	/**
	 * `reset` replaces the list with `sessions`; otherwise `sessions` replace or join by `sessionId` and `removed` leave. The page orders them with {@link newestPastFirst}.
	 * Each row leaves out the paths {@link pastOfWire} derives from it and `home`, the server's home directory.
	 */
	| { t: "past"; reset: boolean; sessions: PastWire[]; removed: string[]; home: string }
	/**
	 * `reset` replaces the view's transcript; otherwise `removed` leave first, then `items` are upserts by id, new ids
	 * appended, so an id in both moves to the end, then `appends` extend the text of items the page already holds.
	 */
	| { t: "items"; view: View; reset: boolean; items: Item[]; removed: string[]; appends?: TextAppend[] }
	/** The files the view's agent changed, in first-touch order: `reset` replaces them; otherwise `files` replace or join by `path`, new paths appended. */
	| { t: "work"; view: View; reset: boolean; files: ChangedFile[] }
	/**
	 * The images the view's agent and its subagents' tools returned, and the web pages and remote items they opened: `reset` replaces both;
	 * otherwise `media` and `sources` join them. The page orders the images with {@link newestMediaFirst} and the sources oldest first.
	 */
	| { t: "media"; view: View; reset: boolean; media: AgentMedia[]; sources: AgentSource[] }
	/** The turns of a view whose Trajectory the socket watches: `reset` replaces them; otherwise `turns` replace or join by `id`, new ids appended. */
	| { t: "turns"; view: View; reset: boolean; turns: Turn[] }
	/** Answers this socket's `start` with `reqId` once the session is ready, or once starting it failed. */
	| { t: "started"; reqId: number; result: StartResult }
	/** Answers this socket's `resume-all` with `reqId` once every session is ready or failed to start; `trust` is the first refusal for untrusted project code. */
	| { t: "resumed-all"; reqId: number; started: { sessionId: string; instanceId: string }[]; errors: string[]; trust?: TrustAsk }
	/** Answers this socket's `complete` for `scope`; `reqId` counts per composer. */
	| { t: "completions"; scope: CompletionScope; reqId: number; items: CompletionItem[]; error: string | null }
	/** Plans as of the last `omp usage` run. `error` is set, and `plans` empty, when that run failed. */
	| { t: "usage"; plans: PlanUsage[]; error: string | null }
	/** Answers `list-models`. `error` is set when the session cannot list or switch models. */
	| { t: "models"; instanceId: string; models: ModelEntry[]; error: string | null }
	/** Answers this socket's `dequeue` or `interrupt` with the messages it took back, steers before follow-ups, each queue oldest first. Nothing answers when none was still waiting. */
	| { t: "withdrawn"; view: LiveView; reqId: number; messages: WithdrawnMessage[] }
	| ModuleMsg
	/**
	 * Every routine, whole, sent when a socket opens and after every change, including each run's progress. `held` is why
	 * the queued runs wait to start, such as memory pressure, `null` when none waits; only the server that runs routines
	 * sends one, and it lives only in memory.
	 */
	| { t: "routines"; routines: Routine[]; held: string | null }
	/** Every scheduled send, whole, soonest first, sent when a socket opens and after every change. */
	| { t: "scheduled"; sends: ScheduledSend[] }
	/** The directories Settings → Workspaces added and hid, whole, sent when a socket opens and after every change. */
	| { t: "workspaces"; list: WorkspaceList<Workspace> }
	/** The projects whose agent code the user trusted, whole, sent when a socket opens and after every change. */
	| { t: "project-trust"; projects: TrustedProject[] }
	/** The pinned sessions' ids, whole, sent when a socket opens and after every change. */
	| { t: "pins"; sessionIds: string[] }
	| { t: "repairs"; sessionIds: string[] }
	/** The page's portable preferences, whole, sent when a socket opens and after every change; `null` until a page seeds them. */
	| { t: "preferences"; values: PagePreferences | null }
	/** Every notice the bell lists, whole, sent when a socket opens and after every change. */
	| { t: "notices"; list: Notice[] }
	/**
	 * Every merge the server waits to make until GitHub allows it, and the latest pull requests it merged at a head pushed
	 * after the merge was queued, whole, sent when a socket opens and after every change.
	 */
	| { t: "merges"; list: QueuedMerge[]; newerHeads: NewerHeadMerge[] }
	/** Every live session's background jobs, by instance id, whole on each change. */
	| { t: "jobs"; jobs: Record<string, BackgroundJob[]> }
	/** Every review draft, posted ones too, whole, sent when a socket opens and after every change. */
	| { t: "review-drafts"; list: ReviewDraft[] }
	/** Every thread started on a reply, with what it holds, in the order they started, whole, sent when a socket opens and after every change. */
	| { t: "threads"; list: ThreadSummary[] }
	/** Every status a program outside the dashboard's terminals reported through `POST /api/program-status`, the latest first, whole, sent when a socket opens and after every change. */
	| { t: "program-statuses"; list: ProgramRecord[] }
	/** One step of this page's `dictation-start` with `captureId`, until its `end`. */
	| { t: "dictation"; captureId: string; event: DictationEvent }
	/** Answers the page's message tagged `ack` once its handler settled: `error` is why it threw, `null` when it did not. */
	| { t: "done"; ack: number; error: string | null };

/** Stored module `id`'s state, whole, sent when a socket opens and after every change. */
export type ModuleMsg<I extends StoredModuleId = StoredModuleId> = { [K in I]: { t: "module"; id: K; value: ModuleValues[K] } }[I];
/** Change stored module `id`'s state by `change`, which that module parses; every socket then gets the state as it is after. A refused change changes nothing. */
export type ModuleChangeMsg<I extends StoredModuleId = StoredModuleId> = { [K in I]: { t: "module-change"; id: K; change: ModuleChanges[K] } }[I];

export type ClientMsg =
	/**
	 * The views this socket shows, replacing the last set: each new one gets its transcript, dropped ones stop streaming.
	 * `trajectories` are the views whose turns it shows, which stream as `turns` the same way, and `media` the views whose
	 * Overview it shows, whose images and sources stream as `media`.
	 */
	| { t: "watch"; views: View[]; trajectories: View[]; media: View[] }
	/**
	 * A prompt to the session, or chat to the subagent (prompt if idle, revive if parked); `delivery` applies while a turn
	 * runs. Only the session's own agent takes `images`.
	 */
	| { t: "prompt"; view: LiveView; text: string; images: PromptImage[]; delivery: Delivery }
	/** Take one message out of the view's queue before the agent gets it, answered with `withdrawn`. `reqId` counts per view. */
	| { t: "dequeue"; reqId: number; view: LiveView; queue: keyof MessageQueue; text: string }
	/** Turn the view's queued follow-up `text` into a steer, which the running turn takes at its next step. */
	| { t: "promote"; view: LiveView; text: string }
	/** Stop the running turn and take back every message waiting on it, answered with `withdrawn`. `reqId` counts per view, shared with `dequeue`. */
	| { t: "interrupt"; reqId: number; view: LiveView }
	/** Stop the running turn while the session still holds a steer, so omp runs that steer now, as an empty Enter does in its terminal. */
	| { t: "flush"; instanceId: string }
	/** Replace user prompt `entryId` of a session this dashboard started with `text`, stopping a running turn first; the session moves to a new file. */
	| { t: "edit-prompt"; instanceId: string; entryId: string; text: string }
	/** Suggestions for the composer text with the caret at `cursor`, resolved against the scope's cwd and its skills and commands. */
	| { t: "complete"; reqId: number; scope: CompletionScope; text: string; cursor: number }
	/** End a live session: stop the omp process this dashboard started, or send SIGTERM to a terminal session's omp. */
	| { t: "end"; instanceId: string }
	/** The page shows live session `instanceId` in a focused window, so its roster row's `unread` turn is read. */
	| { t: "read"; instanceId: string }
	/** Remove the status a program outside the dashboard's terminals reported under `id`; every socket then gets the statuses as they are after. */
	| { t: "clear-program-status"; id: string }
	/** Start a dashboard session: on this computer, or with `machine` on that paired machine, which answers it. `reqId` counts per page and comes back with the answer. */
	| ({ t: "start"; reqId: number; machine: string | null } & StartRequest)
	/** Resume each of these past sessions, as `start` with `resume` does. `reqId` counts per page and comes back with the answer. */
	| { t: "resume-all"; reqId: number; sessionIds: string[] }
	/** Move an interrupted or discarded session to the past sessions. */
	| { t: "move-to-past"; sessionId: string }
	/** Retitle session `sessionId` as the user's own title: through its omp while this dashboard runs it, else in its saved omp file. */
	| { t: "rename-session"; sessionId: string; title: string }
	/** Models a session this dashboard started can switch to. */
	| { t: "list-models"; instanceId: string }
	/** Switch a session this dashboard started to another model and, when `thinking` names one, thinking level, as picking a model role does. */
	| { t: "set-model"; instanceId: string; model: ModelOption; thinking: string | null }
	/** Switch a session this dashboard started to another thinking level, one of its `thinkingLevels`. */
	| { t: "set-thinking"; instanceId: string; level: string }
	/** Turn omp's `/fast` on or off for a session this dashboard started. */
	| { t: "set-fast"; instanceId: string; enabled: boolean }
	/** Run an idle dashboard session's native context-maintenance slash command. */
	| { t: "context"; instanceId: string; action: ContextAction }
	/** Turn automatic compaction on or off for this dashboard session only. */
	| { t: "set-auto-compaction"; instanceId: string; enabled: boolean }
	/** Enable or disable this dashboard session's configured advisor through `/advisor`. */
	| { t: "set-advisor"; instanceId: string; enabled: boolean }
	/** Set, pause, resume, or clear a dashboard session's goal through native RPC. */
	| { t: "goal"; instanceId: string; change: GoalChange }
	/** Reply to one of a live session's pending `requests`. */
	| { t: "answer"; instanceId: string; requestId: string; answer: UserAnswer }
	/** Cancel a running subagent of a live session without stopping the session's turn. */
	| { t: "cancel-agent"; view: LiveView & { agentId: string } }
	/** The page's copy of a view's items fell out of step with the server's (an append's `from` did not match): send them all again. */
	| { t: "resync"; view: View }
	| ModuleChangeMsg
	/** Change the routines, or run one now; every socket then gets the routines as they are after. */
	| { t: "routine"; change: RoutineChange }
	/** Schedule a message or a session start, cancel one, take one back to edit, or send one now; every socket then gets the scheduled sends as they are after. */
	| { t: "schedule"; change: ScheduledChange }
	/** Pin or unpin sessions; every socket then gets the pins as they are after. */
	| { t: "pin"; change: PinChange }
	/** Set or remove one portable preference, or seed them all while the server keeps none; every socket then gets the preferences as they are after. */
	| { t: "preference"; change: PreferenceChange }
	/** Change a review draft's verdict, summary, or findings, or discard it; every socket then gets the drafts as they are after. */
	| { t: "review-draft"; change: ReviewDraftEdit }
	/** Update notices `ids`, mark them seen or read, or clear them. */
	| { t: "notice"; ids: string[]; op: NoticeOp }
	/** Open this computer's microphone for a composer, with the settings of directory `cwd`; never replayed, so a reconnect opens none. */
	| { t: "dictation-start"; captureId: string; cwd: string }
	/** Stop this socket's capture `captureId`, which ends with what was said. */
	| { t: "dictation-stop"; captureId: string }
	/** Close the microphone of this socket's capture `captureId` at once, keeping nothing it heard. */
	| { t: "dictation-discard"; captureId: string }
	/** Page load `client`'s activity events, numbered from `first`; only the server holding `server.lock` stores them, and a batch sent again changes nothing. */
	| { t: "activity"; client: string; first: number; events: ActivityEvent[] };

/** A {@link ClientMsg} the page waits on: `ack`, counted per page, asks for a `done` once the server has handled it, and `floor` is the lowest `ack` the page still waits on. */
export type AckedFrame = ClientMsg & { ack: number; floor: number };

/** Sent after `watch` each time the page's socket opens: every message it still waits on, oldest first. */
export type ResumeFrame = { t: "resume"; frames: AckedFrame[] };

/** A message as it crosses the socket. */
export type ClientFrame = ClientMsg | AckedFrame | ResumeFrame;
