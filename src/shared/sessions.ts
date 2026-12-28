/** Sessions as the roster, the panes, and the new-session draft see them: live hosts, past sessions, views, requests, and starts. */
import { BASE64, isNonEmpty, isObject, type Parsed } from "../json";
import type { BranchChoice } from "./git";
import { type CheckState, type LinkedPullRequest, parsePullRequest, type PullRequest, samePullRequest } from "./github";
import type { ModelOption } from "./models";
import type { TrustAsk } from "./project-trust";
import type { AdvisorState, CompactionState, GoalSlot, SessionLoop } from "./session-controls";
import type { Workspace } from "./workspaces";

export type HostStatus = "working" | "idle" | "needs-input" | "unknown";

export const AGENT_STATUSES = ["running", "idle", "parked", "aborted"] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

/**
 * How a message sent while a turn runs reaches the agent, as omp's terminal sends it. Enter steers, and omp delivers a
 * `steer` after the current tool call. Ctrl+Enter sends a `followUp`, which omp delivers once the agent finishes its
 * turn. An idle agent takes either as a new prompt.
 */
export type Delivery = "steer" | "followUp";

/**
 * Messages waiting on a running turn, oldest first, in omp's two queues. A dashboard session reports omp's own queues.
 * Collab reports neither, so in a terminal session `steering` stays empty and `followUp` holds what the dashboard
 * keeps back until the turn ends.
 */
export interface MessageQueue {
	steering: string[];
	followUp: string[];
}

export const EMPTY_QUEUE: MessageQueue = { steering: [], followUp: [] };

/** What follows `#` in the page link to a session; the server writes such links into pull request descriptions. */
export const SESSION_HASH_PREFIX = "session/";

export const hashForSession = (sessionId: string): string => `#${SESSION_HASH_PREFIX}${encodeURIComponent(sessionId)}`;

/** A subagent of a session. The main agent is the session itself and is not listed. */
export interface AgentRow {
	id: string;
	/** Agent type, e.g. `task` or `explore`. */
	kind: string;
	/** Parent subagent id; `null` when the session's main agent spawned it. */
	parentId: string | null;
	status: AgentStatus;
	/** What it is doing now, or else its task, as one line. */
	activity: string | null;
	/** The model it runs on, as omp resolved it: `provider/id`, with `:level` when a thinking level was set; `null` until omp reports it. */
	model: string | null;
	/** When it first started, in ms since the epoch, kept when it runs again, so a resumed subagent's run time counts its idle gap too; `null` when the dashboard never learned it. */
	startedAt: number | null;
	/** When it stopped running, in ms since the epoch, kept while it stays stopped; `null` while it runs or when the dashboard never saw it stop. */
	endedAt: number | null;
	/** Whether the dashboard can message it: a writable terminal room and an agent that is not aborted, or a running subagent of a session this dashboard started. */
	canMessage: boolean;
	queue: MessageQueue;
	/**
	 * An eval run that `scripts/evals/run.ts` started from the session as its own omp, which the dashboard lists and opens
	 * but cannot stop or message, and which the session does not wait on.
	 */
	evalRun?: true;
}

export const SHIP_STAGES = ["ticket", "plan", "implement", "draft_pr", "interface_review", "thermonuclear", "ready_gate", "live", "merged"] as const;
export const SHIP_WORK = ["rebase", "fix_comments", "fix_ci", "reply_needed"] as const;

export type ShipStage = (typeof SHIP_STAGES)[number];
export type ShipWork = (typeof SHIP_WORK)[number];

/** Each /ship stage's and live work's name on the dashboard. */
export const SHIP_LABEL: Record<ShipStage | ShipWork, string> = {
	ticket: "Ticket",
	plan: "Plan",
	implement: "Build",
	draft_pr: "Draft PR",
	interface_review: "Interface review",
	thermonuclear: "Code review",
	ready_gate: "Ready check",
	live: "Live",
	merged: "Merged",
	rebase: "Rebasing",
	fix_comments: "Fixing comments",
	fix_ci: "Fixing CI",
	reply_needed: "Reply needed",
};

/** Where `stage` falls in {@link SHIP_STAGES}, `0` for the ticket. */
export const stageIndex = (stage: ShipStage): number => SHIP_STAGES.indexOf(stage);

/** A /ship run going back from stage `from` to the earlier stage `to`, `count` times, for live work `work`, `null` when it did none then. */
export interface ShipReturn {
	from: ShipStage;
	to: ShipStage;
	count: number;
	work: ShipWork | null;
}

/** A /ship run's progress as its latest `omp-ship.state` entry records it. */
export interface ShipEntry {
	stage: ShipStage;
	work?: ShipWork;
	issue?: string;
	pr?: number;
}

/** A /ship run's progress: its latest entry, and each time it went back to an earlier stage, one per `from`, `to`, and `work`, in first-return order. */
export interface ShipProgress extends ShipEntry {
	returns: readonly ShipReturn[];
}

/** A land run's stages: work on its branch, the `land` tool running the checks on the merged result, and landed. */
export const LAND_STAGES = ["build", "checks", "landed"] as const;
/** Why a `land` call did not land, as its result names it. */
export const LAND_SETBACKS = ["refused", "conflict", "failed", "rejected"] as const;

export type LandStage = (typeof LAND_STAGES)[number];
export type LandSetback = (typeof LAND_SETBACKS)[number];

/** Each land stage's and setback's name on the dashboard. */
export const LAND_LABEL: Record<LandStage | LandSetback, string> = {
	build: "Build",
	checks: "Checks",
	landed: "Landed",
	refused: "Refused",
	conflict: "Conflict",
	failed: "Check failed",
	rejected: "Push refused",
};

/** A land call sent back to the build `count` times for `why`. */
export interface LandReturn {
	why: LandSetback;
	count: number;
}

/** A session's land run, from its first `land` call: the stage it is at, and each setback that sent it back to the build, in first-return order. */
export interface LandProgress {
	stage: LandStage;
	returns: readonly LandReturn[];
}

/** An arena a session ran, as its `arena` tool recorded it: subagents given the same task, its judge, and the runner it kept. */
export interface ArenaRecord {
	/** What every runner was asked to produce. */
	task: string;
	/** The competing subagents' ids, in the order they were spawned, which seats them A, B, C. */
	runners: string[];
	judge: string | null;
	/** The runner picked as the base; `null` until the pick. */
	base: string | null;
	/** What the base took from the other runners. */
	grafts: { from: string; what: string }[];
}

/** A branch a session works on. */
export interface SessionBranch {
	name: string;
	/** Whether it is checked out in a linked worktree, which copying it can free; otherwise in the repository's main checkout. */
	linked: boolean;
	/** The repository's default branch, as `origin/HEAD` names it, which a pull request from this branch merges into; `null` when git has not recorded one. */
	defaultBranch: string | null;
	/**
	 * The pull request this branch heads, open or merged, as the pull request list says or GitHub answered when asked
	 * about the branch; `null` while none names one.
	 */
	pullRequest: PullRequest | null;
}

/** What the index of session files knows of a session: the pull requests it worked on, its /ship stage, its worktree, its branch, and its workspace. */
export interface SessionFacts {
	/** What the session and its subagents submitted or worked on; the session's own first. */
	pullRequests: LinkedPullRequest[];
	ship: ShipProgress | null;
	/** The session's land run, `null` before its first `land` call. */
	land: LandProgress | null;
	/** The Linear issues the session's own Linear calls created or updated, by id such as `ENG-123`, in first-saved order. */
	issues: readonly string[];
	/** The arenas the session recorded, in the order it started them. */
	arenas: readonly ArenaRecord[];
	/**
	 * The linked git worktree the session works in, when its own bash calls last ran in one of its working directory's repository other
	 * than the checkout its working directory is in; `null` when it works in that checkout.
	 */
	worktree: string | null;
	/**
	 * The branch the session works on in its `worktree`, else its `cwd`: the one checked out now in a linked worktree, or in a main
	 * checkout the one checked out when the session last wrote; `null` on a detached HEAD, outside git, or once that directory is gone.
	 */
	branch: SessionBranch | null;
	/**
	 * The workspace the session counts in when that differs from its `cwd`: its repository's main checkout while `cwd` is in a linked
	 * worktree, or was in one that is gone; `null` counts it in `cwd` itself.
	 */
	workspace: Workspace | null;
	/** Whether `cwd` was gone when git was asked and no repository claimed it, so no picker offers it as a workspace. */
	gone: boolean;
}

interface RosterHostBase extends SessionFacts {
	/** Collab instance id for terminal sessions, a dashboard-assigned id for dashboard sessions. Stable across `/new`. */
	instanceId: string;
	pid: number;
	sessionId: string;
	sessionName: string | null;
	cwd: string;
	/** `cwd` with the home directory shortened to `~`. */
	cwdDisplay: string;
	model: string | null;
	/** omp's thinking level (`off`, `low`, … `xhigh`), or `null` before the session reports one. */
	thinkingLevel: string | null;
	/** How full the context window is, or `null` before the session reports it. */
	context: ContextUsage | null;
	startedAt: number;
	status: HostStatus;
	control: ControlPhase;
	agents: AgentRow[];
	/** Questions the session waits on, oldest first. */
	requests: UserRequest[];
	/** What waits on the main agent's turn. */
	queue: MessageQueue;
	/** The main agent's turn that ended since you last looked at the session; `null` once you did, or while a turn runs. */
	unread: UnreadTurn | null;
	/** The main agent's turn that last ended, which a look leaves in place; `null` before one ends under this server, or once the next starts. */
	lastTurn: UnreadTurn | null;
	/**
	 * Whether the main agent's running turn waits on work it started instead of working itself: its tool calls in flight are only `wait`
	 * or `task` calls, or, between calls, its last ones were; `false` once it starts any other tool or its turn ends.
	 */
	turnWaits: boolean;
	/** What the main agent's running turn is doing now, as one line: its latest tool call's intent, else its most telling argument; `null` before its first tool call or once the turn ends. */
	activity: string | null;
	/** When the main agent's running turn started, in ms since the epoch; `null` between turns, or when this server did not hear the turn start. */
	turnStartedAt: number | null;
	/** The scheduled check the session waits on, such as a send it scheduled for itself or a pull request it watches; `null` while none waits. */
	scheduledCheck: ScheduledCheck | null;
	/** The paired machine whose server runs the session, `null` for this computer's own. */
	machine: RowMachine | null;
}

/** The machine a remote session's row came from: its id and name in Settings › Machines, and, while it is offline, when its rows were last heard; those rows are read only. */
export interface RowMachine {
	id: string;
	name: string;
	lastSeenAt: string | null;
}

/** A pull request a session watches, with its checks as the watch last saw them, `null` before the watch saw it. */
export interface WatchedChecks {
	pr: PullRequest;
	checks: CheckState | null;
}

/** A check that wakes a session later: a scheduled send to it, the soonest one when several wait, else the pull requests it watches. `calm` is a send that waits for a calm, plugged-in computer from `at` on. */
export type ScheduledCheck = { kind: "send"; at: number; calm?: true } | { kind: "pull-request"; prs: WatchedChecks[] };

/** Whether a watched pull request's checks are done and green, or it has none, so nothing about it is left to wait on. */
const checksPassed = ({ checks }: WatchedChecks): boolean => checks === "passing" || checks === "none";

/** A turn that ended: when, in ms since the epoch, and the first line of its reply, `null` when it ended on none. */
export interface UnreadTurn {
	at: number;
	reply: string | null;
}

export type RosterHost = RosterHostBase &
	(
		| { source: "terminal"; participants: number; relayConnected: boolean }
		/** Started by this dashboard, which can end it. `private` when ending it deletes it with everything it wrote. */
		| {
				source: "dashboard";
				thinkingLevels: string[];
				switching: boolean;
				fast: FastMode | null;
				compaction: CompactionState;
				advisor: AdvisorState | null;
				goal: GoalSlot;
				/** `null` while loop mode is off. */
				loop: SessionLoop | null;
				private: boolean;
				/** The first message sent to its main agent, which the New session dialog compares a new prompt with; absent before one, or from a paired machine whose dashboard predates it. */
				firstPrompt?: string;
		  }
	);

/** Whether `host`'s main agent only waits on a subagent that still runs: its turn ended, or sits only in `wait` or `task` calls. An eval run is never waited on. */
export const awaitsSubagents = (host: Pick<RosterHost, "status" | "turnWaits" | "agents">): boolean =>
	(host.status === "idle" || (host.status === "working" && host.turnWaits)) && host.agents.some(agent => agent.status === "running" && !agent.evalRun);

/**
 * Whether `host`'s turn ended to wait on a scheduled check, so it needs nothing from you until the check wakes it; once
 * every pull request it watches passes its checks, it waits on you again, since a passing check wakes no session.
 */
export const awaitsScheduled = (host: Pick<RosterHost, "status" | "scheduledCheck">): boolean =>
	host.status === "idle" && host.scheduledCheck !== null && !(host.scheduledCheck.kind === "pull-request" && host.scheduledCheck.prs.every(checksPassed));

/** Whether `host` waits on its watched pull requests' checks, which puts its row in its workspace's Waiting on CI group. */
export const awaitsCi = (host: Pick<RosterHost, "status" | "scheduledCheck">): boolean => awaitsScheduled(host) && host.scheduledCheck?.kind === "pull-request";

/**
 * Why `host` stopped for the user, `null` while it has not: its oldest open question, else a wait with no question relayed
 * (a terminal session's own dialog, or the placeholder a terminal session shows until its host replays the question),
 * else its ended turn once no subagent it waits on still runs and no scheduled check waits.
 */
export type Stop = { kind: "ask"; request: UserRequest } | { kind: "input" } | { kind: "turn-ended" };

export function stopOf(host: Pick<RosterHost, "requests" | "status" | "turnWaits" | "agents" | "scheduledCheck">): Stop | null {
	const [request] = host.requests;
	if (request) return { kind: "ask", request };
	if (host.status === "needs-input") return { kind: "input" };
	if (host.status === "idle" && !awaitsSubagents(host) && !awaitsScheduled(host)) return { kind: "turn-ended" };
	return null;
}

/** omp's `/fast` for the session's model: whether you turned it on, and whether requests go out on the priority tier. */
export interface FastMode {
	enabled: boolean;
	active: boolean;
}

/** Context-window occupancy as omp's status line counts it. */
export interface ContextUsage {
	tokens: number;
	window: number;
}

/** The agent that wrote a session file: omp, or Claude Code and Codex, whose sessions the dashboard only reads. */
export const SESSION_SOURCES = ["omp", "claude-code", "codex"] as const;
export type SessionSource = (typeof SESSION_SOURCES)[number];

/** A session that has no live host, read from its file on disk. */
export interface PastSession extends SessionFacts {
	sessionId: string;
	/** Its title, else its first prompt as one line; `null` when it has neither. */
	title: string | null;
	cwd: string;
	/** Only an omp session resumes or forks; the others are read-only. */
	source: SessionSource;
	cwdDisplay: string;
	/** Its last message, else the last write to its file, in ms since the epoch. */
	modifiedAt: number;
	/** The dashboard started it, and it stopped without **End session**: with the dashboard server, or on its own. */
	interrupted: boolean;
	/** Why the dashboard ended it; `null` when nothing recorded one, such as a session interrupted or ended before causes were kept. `discard` keeps it in its workspace, not Past, until opening it resumes it. */
	ended: EndCause | null;
	/** What it asked of you before it was interrupted or an idle stop ended it, which keeps it in the Inbox until **Done**; `null` when it asks nothing. */
	request: LeftRequest | null;
}

/** What a session's last turn asks of you, in a few words, and when that turn ended, in ms since the epoch. */
export interface LeftRequest {
	at: number;
	text: string;
}

/** The ends the dashboard makes on its own while a session idles, the idle or memory stop or a discard: the session only waits, and a prompt resumes it. */
export const SLEEP_CAUSES = ["idle", "memory", "discard"] as const;

/** Who ended a session: you with **Archive session**, the session itself, the cleanup after its merge, its project's Pilot, or one of {@link SLEEP_CAUSES}. */
export const END_CAUSES = ["user", "self", "merge", "pilot", ...SLEEP_CAUSES] as const;
export type EndCause = (typeof END_CAUSES)[number];

/** Whether `cause` only stopped an idle session, which keeps its work and resumes on the next prompt. */
export const endSleeps = (cause: EndCause): boolean => (SLEEP_CAUSES as readonly EndCause[]).includes(cause);

/** A saved conversation whose prompts or replies hold every word of a search: `GET /api/conversations?q=`. */
export interface ConversationHit {
	sessionId: string;
	/** The transcript item of its latest message that holds every word, which the page scrolls to. */
	messageId: string;
	role: "user" | "assistant";
	/** That message on one line, cut around the first word searched. */
	snippet: string;
	/** How many of its prompts and replies hold every word. */
	matches: number;
}

export interface ConversationSearchAnswer {
	/** Every match, the session whose file changed last first. */
	hits: ConversationHit[];
}

export interface LiveView {
	kind: "live";
	instanceId: string;
	agentId: string | null;
}

export interface PastView {
	kind: "past";
	sessionId: string;
}

/** What the conversation pane shows: a live session or one of its subagents, or a past session's saved transcript. */
export type View = LiveView | PastView;

/** The image types a prompt can carry: the ones every model omp sends images to reads. */
export const PROMPT_IMAGE_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/gif", "image/webp"];
/** The most image bytes one prompt carries. The server's socket takes messages big enough for their base64. */
export const MAX_PROMPT_IMAGE_BYTES = 32 * 1024 * 1024;

/** An image sent with a prompt, as omp's `ImageContent` takes it: the file's bytes in base64 and its type. */
export interface PromptImage {
	data: string;
	mimeType: string;
}

/** A queued message taken back before the agent got it, as the composer restores it. */
export interface WithdrawnMessage {
	text: string;
	images: PromptImage[];
}

/** The past list's order: newest first, ties by session id. */
export const newestPastFirst = (a: PastSession, b: PastSession): number => b.modifiedAt - a.modifiedAt || b.sessionId.localeCompare(a.sessionId);

/** One row of a select request. */
export interface RequestOption {
	label: string;
	description: string | null;
}

/** One question of an `ask` request. */
export interface AskQuestion {
	id: string;
	question: string;
	header: string | null;
	options: RequestOption[];
	multi: boolean;
	/** The row omp suggests, by index. */
	recommended: number | null;
	/** The pictures on this computer the question shows, as the `ask` tool's form wrote their paths; absent when it shows none. */
	images?: string[];
}

/** The answer to one {@link AskQuestion}: the picked rows' labels, and the typed text when the user wrote their own. */
export interface AskReply {
	id: string;
	selected: string[];
	custom: string | null;
}

/** A text request's field: one line, several lines, or one line that hides what you type, such as an extension's API key prompt. */
export type TextField = "line" | "lines" | "secret";

/**
 * A question a live session waits on: omp's `ask` tool or an extension dialog. A dashboard session gets each `ask` call
 * whole, as one `ask` request. A terminal session gets it as a chain of the others: picking `Other (type your own)` brings
 * a text request, and each pick in a multi-select question brings the same select back with that row checked.
 */
export type UserRequest = {
	id: string;
	/** The call waiting for this approval, distinct from the request id used to reply. */
	toolCallId?: string;
	/** The enclosing eval or bash call, when approval is for a call dispatched inside it. */
	parentToolCallId?: string;
	title: string;
	/** When omp stops waiting and takes its default, in ms since the epoch; `null` when it waits for good. */
	deadline: number | null;
} & (
	/**
	 * `checkboxes`: how many leading rows are checkboxes, the rest being actions such as Done selecting; 0 for a plain
	 * pick. `checked`: the checkbox rows ticked so far.
	 */
	| { kind: "select"; options: RequestOption[]; checkboxes: number; checked: number[] }
	| { kind: "confirm"; message: string }
	| { kind: "text"; field: TextField; placeholder: string | null; prefill: string }
	| { kind: "ask"; questions: AskQuestion[] }
);

/** A reply to a {@link UserRequest}: a row label or typed text, a yes or no, every `ask` answer in question order, or a dismissal. */
export type UserAnswer =
	| { kind: "value"; value: string }
	| { kind: "confirm"; confirmed: boolean }
	| { kind: "ask"; answers: AskReply[] }
	| { kind: "cancel" };

/**
 * Whether the dashboard can prompt and stop the session right now. Transcripts are read from disk
 * and never wait on it. Terminal sessions go through a Collab room; dashboard sessions are always live.
 */
export type ControlPhase =
	| { phase: "connecting" }
	| { phase: "live"; readOnly: boolean }
	| { phase: "reconnecting"; reason: string }
	| { phase: "ended"; reason: string };

/** What a session started from a quick action works on: a pull request. */
export type WorkItem = { kind: "pull-request"; pr: PullRequest };

/** Whether `links`, a session's pull requests, name `item`. */
export const worksOn = (links: Pick<RosterHost, "pullRequests">, item: WorkItem): boolean => links.pullRequests.some(pr => samePullRequest(pr, item.pr));

/**
 * What a `start` asks for: a new session in `cwd` (absolute, or starting with `~`) that takes `prompt` and `images` as
 * its first message, on `branch` when it names one, else in `cwd` as it is, on `model` when it names one, else on omp's
 * default, at thinking level `thinking` when it names one, through skill `skill`, the one pinned in the settings,
 * when it names one, and linked to `subject` from its start, before its tool calls name it; a fork holding the view's
 * history before the user prompt `entryId`, its file left untouched; a thread holding the view's history through the
 * reply `entryId`, its file left untouched too; or past session `sessionId` continued in its own file, as `omp --resume` does.
 */
export type StartRequest =
	| {
			kind: "new";
			cwd: string;
			prompt: string;
			images: PromptImage[];
			branch: BranchChoice | null;
			model: ModelOption | null;
			thinking: string | null;
			skill: string | null;
			subject: WorkItem | null;
			/** The project the session joins once omp starts, before its first turn reads the project's brief; `null` for none. */
			projectId: string | null;
			/** The steps of `projectId` the session works on, which it claims as it joins; empty without a project. */
			stepIds: string[];
			/** Explicit independent task identity; overrides the subject for intentional disjoint work. */
			taskId: string | null;
			/** The session reviews `subject`, a pull request, as a review draft it saves through the dashboard's `save_review_draft` tool rather than posting on GitHub. */
			reviewDraft: boolean;
			/** The session is deleted, with everything it wrote, when it ends, and omp remembers nothing of it; it works on no project, task, or review draft. */
			private: boolean;
			/** When a session here already owns `subject`, the prompt goes to it instead of a new session: as a follow-up while it runs, else resumed. */
			reachOwner: boolean;
			/** Started by a repair action, so the sidebar lists it under **Repairs** until it needs you. */
			repair: boolean;
	  }
	| { kind: "fork"; view: View; entryId: string }
	| { kind: "thread"; view: View; entryId: string }
	| { kind: "resume"; sessionId: string };
/** A `start` of a new session. */
export type NewSessionRequest = Extract<StartRequest, { kind: "new" }>;
/** A new session in `cwd` on `prompt`, with no images, branch, model, thinking level, skill, or subject but those `options` name. */
export const newSessionRequest = (cwd: string, prompt: string, options: Partial<Omit<NewSessionRequest, "kind" | "cwd" | "prompt">> = {}): NewSessionRequest => ({
	kind: "new",
	cwd,
	prompt,
	images: [],
	branch: null,
	model: null,
	thinking: null,
	skill: null,
	subject: null,
	projectId: null,
	stepIds: [],
	taskId: null,
	reviewDraft: false,
	private: false,
	reachOwner: false,
	repair: false,
	...options,
});

/** The longest base64 of {@link MAX_PROMPT_IMAGE_BYTES}. */
const MAX_PROMPT_IMAGE_BASE64 = Math.ceil(MAX_PROMPT_IMAGE_BYTES / 3) * 4;

/** A prompt's images: `[]` when it sends none, `null` for anything but images of {@link PROMPT_IMAGE_TYPES} within the size limit. */
export function parseImages(value: unknown): Parsed<PromptImage[]> {
	if (value === undefined) return { ok: [] };
	if (!Array.isArray(value)) return null;
	const images: PromptImage[] = [];
	let size = 0;
	for (const image of value) {
		if (!isObject(image) || typeof image.data !== "string" || typeof image.mimeType !== "string") return null;
		if (!PROMPT_IMAGE_TYPES.includes(image.mimeType) || !BASE64.test(image.data)) return null;
		size += image.data.length;
		images.push({ data: image.data, mimeType: image.mimeType });
	}
	return size <= MAX_PROMPT_IMAGE_BASE64 ? { ok: images } : null;
}

export function parseModel(value: unknown): Parsed<ModelOption> {
	return isObject(value) && isNonEmpty(value.provider) && isNonEmpty(value.id) ? { ok: { provider: value.provider, id: value.id } } : null;
}

/** `{ ok: null }` for none, which keeps omp's thinking level. */
export function parseThinking(value: unknown): Parsed<string | null> {
	if (value === null || value === undefined) return { ok: null };
	return isNonEmpty(value) ? { ok: value } : null;
}

/** `{ ok: null }` for no pinned skill; only one token passes, as `/skill:<name>` takes a name. */
function parseSkill(value: unknown): Parsed<string | null> {
	if (value === null || value === undefined) return { ok: null };
	return typeof value === "string" && /^\S+$/.test(value) ? { ok: value } : null;
}

/** `{ ok: null }` for no branch. */
export function parseBranchChoice(value: unknown): Parsed<BranchChoice | null> {
	if (value === null || value === undefined) return { ok: null };
	if (!isObject(value) || !isNonEmpty(value.name)) return null;
	if (value.kind === "existing" || value.kind === "work") return { ok: { kind: value.kind, name: value.name } };
	return value.kind === "new" && isNonEmpty(value.base) ? { ok: { kind: "new", name: value.name, base: value.base } } : null;
}

/** `{ ok: null }` for a start that works on nothing in particular. */
function parseWorkItem(value: unknown): Parsed<WorkItem | null> {
	if (value === null || value === undefined) return { ok: null };
	if (!isObject(value)) return null;
	// A start scheduled on a Linear issue before the dashboard dropped Linear works on nothing in particular.
	if (value.kind === "ticket") return { ok: null };
	if (value.kind !== "pull-request" || !isObject(value.pr)) return null;
	const pr = parsePullRequest(value.pr.owner, value.pr.repo, value.pr.number);
	return pr && { ok: { kind: "pull-request", pr: pr.ok } };
}

/**
 * A new session's start, as the socket's `start` carries one and `scheduled.json` keeps one: `null` without a `cwd`, without
 * a prompt or an image, or when an option is of the wrong type; options left out take {@link newSessionRequest}'s defaults.
 */
export function parseNewSessionRequest(value: unknown): Parsed<NewSessionRequest> {
	if (!isObject(value) || value.kind !== "new") return null;
	const { cwd, prompt, projectId = null, stepIds = [], taskId = null, reviewDraft = false, private: isPrivate = false, reachOwner = false, repair = false } = value;
	const images = parseImages(value.images);
	const branch = parseBranchChoice(value.branch);
	// `null` starts on omp's default model.
	const model = value.model === null || value.model === undefined ? { ok: null } : parseModel(value.model);
	const thinking = parseThinking(value.thinking);
	const skill = parseSkill(value.skill);
	const subject = parseWorkItem(value.subject);
	if (!isNonEmpty(cwd) || typeof prompt !== "string" || !images || !branch || !model || !thinking || !skill || !subject) return null;
	if (projectId !== null && !isNonEmpty(projectId)) return null;
	// Only a project has steps to claim.
	if (!Array.isArray(stepIds) || !stepIds.every(isNonEmpty) || (stepIds.length > 0 && projectId === null)) return null;
	if (taskId !== null && !isNonEmpty(taskId)) return null;
	// Only a pull request has a review draft.
	if (typeof reviewDraft !== "boolean" || (reviewDraft && subject.ok?.kind !== "pull-request")) return null;
	// A private session leaves nothing behind, so nothing may link to it.
	if (typeof isPrivate !== "boolean" || (isPrivate && (projectId !== null || taskId !== null || reviewDraft))) return null;
	// Only a pull request has an owner to reach.
	if (typeof reachOwner !== "boolean" || (reachOwner && subject.ok?.kind !== "pull-request")) return null;
	// Only a pull request has a repair.
	if (typeof repair !== "boolean" || (repair && subject.ok?.kind !== "pull-request")) return null;
	return prompt.trim() || images.ok.length > 0
		? { ok: newSessionRequest(cwd, prompt, { images: images.ok, branch: branch.ok, model: model.ok, thinking: thinking.ok, skill: skill.ok, subject: subject.ok, projectId, stepIds, taskId, reviewDraft, private: isPrivate, reachOwner, repair }) }
		: null;
}

/** `GET /api/skills?cwd=<dir>`: one skill a session started in that directory can invoke as `/skill:<name>`. */
export interface SkillOption {
	name: string;
	description: string | null;
}
/**
 * The session that already works on the task a start asked for, with its `~`-shortened directory: `here` when this
 * dashboard runs it, with its name, else the `port` of the dashboard that does.
 */
export type TaskOwner = { here: true; instanceId: string; sessionName: string | null; cwdDisplay: string } | { here: false; port: number; cwdDisplay: string };
/** Why a start failed: `trust` when the project's agent code is not trusted yet, for the page to ask, and `owner` when another session already works on its task. */
export interface StartFailure {
	error: string;
	trust?: TrustAsk;
	owner?: TaskOwner;
}
/**
 * `workspace` is the absolute directory of the workspace the session counts in: its repository's main checkout when it
 * runs in a linked worktree, else the directory it runs in. `prompt` is the text of the prompt a fork branched at, for the
 * composer; `null` for the other kinds.
 */
export type StartResult = { ok: true; instanceId: string; workspace: string; prompt: string | null } | ({ ok: false } & StartFailure);
/** A new session's start as a module sees it: the session's id once it runs, or why it did not start. */
export type SessionStart = { ok: true; sessionId: string } | { ok: false; error: string };
/** Where `/` and `@` resolve: an open live view's session, or the directory the new-session draft will start omp in. */
export type CompletionScope = { kind: "live"; view: LiveView } | { kind: "new"; cwd: string };
/** One `/` or `@` suggestion, with the composer text and caret it produces when accepted (omp's own insertion). */
export interface CompletionItem {
	kind: "command" | "skill" | "file" | "directory";
	label: string;
	description: string | null;
	text: string;
	cursor: number;
}
