/** What the page holds of the dashboard, and how the server's messages and the page's own actions change it. */
import type { PlanUsage } from "../src/shared/models";
import type { NewerHeadMerge, QueuedMerge } from "../src/shared/merge-queue";
import type { Notice } from "../src/shared/notices";
import type { TrustedProject } from "../src/shared/project-trust";
import { type ModuleChangeMsg, pastOfWire, type ServerMsg } from "../src/shared/protocol";
import type { ReviewDraft } from "../src/shared/review-drafts";
import { applyPins, type PinChange } from "../src/shared/pins";
import type { ScheduledSend } from "../src/shared/scheduled";
import { splitRemoteId } from "../src/shared/machines";
import { newestPastFirst, type PastSession, type RosterHost, type View } from "../src/shared/sessions";
import type { ThreadSummary } from "../src/shared/threads";
import type { Workspace, WorkspaceList } from "../src/shared/workspaces";
import type { Routine } from "../src/routines";
import { applyDelta } from "./keyed-list";
import { changeModuleState, EMPTY_MODULE_STATES, type ModuleStates } from "./modules";
import type { Completions } from "./pane-store";
import { changePanes, DEFAULT_SPLIT_RATIOS, type PaneCommand, type PaneNavigation, type SplitRatios } from "./pane-navigation";
import type { ModelList } from "./reads";
import { EMPTY_LAYOUT, endSession, hashForLayout, hashForRoute, type Layout, type Page, type Route, sameView } from "./routing";
import { liveHost } from "./sessions";
import { beginStart, dismissSettled, dismissTrust, dropHidden, failStart, settleResumeAll, settleStart, type StartKind, type StartOp, type Starts } from "./starts";

export interface DashboardState extends PaneNavigation {
	connected: boolean;
	/** This computer's live sessions; a paired machine's are in {@link remoteHosts}, so the Board, alerts, and mentions never see them. */
	hosts: RosterHost[];
	/** The paired machines' live sessions, which the roster's machine folders and the Inbox list and a pane opens through this computer. */
	remoteHosts: RosterHost[];
	rosterError: string | null;
	/** Sessions without a live host, newest first. */
	past: PastSession[];
	/** Whether the server has sent its session lists, the roster and then the past sessions, since the page loaded. */
	listed: boolean;
	/** What the URL hash shows over the panes: a page, or a `#session/<id>` link until the session lists show where it runs; `null` for the panes. */
	cover: Exclude<Route, { kind: "panes" }> | null;
	/** The last outbound URL instruction, a new object for each; incoming history never emits one. */
	historyWrite: { hash: string; mode: "push" | "replace" } | null;
	/** Last roster row seen for each open live session, by instance id, kept after it leaves the roster. */
	lastHosts: Map<string, RosterHost>;
	/** Starts of new, forked, resumed, and quick-action sessions, and of **Resume all**, by the `reqId` the server answers with. */
	starts: Starts;
	/** The server's last answer to the new-session draft's `complete`. */
	newSessionCompletions: Completions | null;
	/** The session this page last started, forked, or resumed, once it is ready, and the workspace it counts in. */
	started: { instanceId: string; workspace: string } | null;
	/** `null` until the server's first `omp usage` run finishes. */
	usage: { plans: PlanUsage[]; error: string | null } | null;
	/** Last model list the server sent for each live session whose menu asked, by instance id. */
	models: Map<string, ModelList>;
	/** Each stored module's state, `null` until the server first sends it; a change shows here before the server answers. */
	modules: ModuleStates;
	/** Every routine, empty until the server first sends them. */
	routines: Routine[];
	/** Why the routines' queued runs wait to start, such as memory pressure, as the server last sent it with the routines; `null` when none waits. */
	held: string | null;
	/** The messages and session starts that wait for a time, soonest first, empty until the server first sends them. */
	scheduled: ScheduledSend[];
	/** The directories Settings → Workspaces added and hid, empty until the server first sends them. */
	workspaceList: WorkspaceList<Workspace>;
	/** The projects whose agent code the user trusted, empty until the server first sends them. */
	trustedProjects: TrustedProject[];
	/** The pinned sessions' ids, empty until the server first sends them; a change shows here before the server answers. */
	pins: string[];
	/** The ids of the sessions repair actions started, which the sidebar lists under **Repairs** until they need you; empty until the server first sends them. */
	repairs: string[];
	/** What the bell lists, empty until the server first sends it. */
	notices: Notice[];
	/** The merges the server waits to make until GitHub allows them, empty until the server first sends them. */
	merges: QueuedMerge[];
	/** The latest pull requests the server merged at a head pushed after the merge was queued, empty until it first sends them. */
	newerHeads: NewerHeadMerge[];
	/** The review drafts the server keeps, posted ones too, empty until the server first sends them. */
	reviewDrafts: ReviewDraft[];
	/** Every thread started on a reply, empty until the server first sends them. */
	threads: ThreadSummary[];
	/** The live sessions this page asked the server to end, by instance id, with the session each ran then, until the server answers. */
	ending: ReadonlyMap<string, string | null>;
}

/** The server messages the reducer takes as they come; the socket router sends the rest to the pane store. */
export type ServerAction = Extract<ServerMsg, { t: "roster" | "past" | "started" | "resumed-all" | "usage" | "models" | "module" | "routines" | "scheduled" | "workspaces" | "project-trust" | "pins" | "repairs" | "notices" | "merges" | "review-drafts" | "threads" }>;

export type Action =
	| { t: "connected"; connected: boolean }
	| { t: "route"; route: Route }
	| { t: "panes"; command: PaneCommand; replace?: boolean }
	| { t: "navigate"; page: Page }
	| { t: "end-success"; instanceId: string; listed: string[] }
	| { t: "start"; reqId: number; op: StartOp }
	/** Start `reqId` failed with no answer from the server: its request was refused or never sent. */
	| { t: "start-failed"; reqId: number; error: string }
	/** A failed start's error goes away; a start under way keeps waiting for its answer. */
	| { t: "dismiss-start"; kind: StartKind }
	/** The page asked the server to end live session `instanceId`. */
	| { t: "end"; instanceId: string }
	/** The server answered the page's end of `instanceId`, whether it ended or failed to. */
	| { t: "ended"; instanceId: string }
	| { t: "new-session-completions"; completions: Completions }
	| ModuleChangeMsg
	| { t: "pin"; change: PinChange }
	/** The trust dialog of start `reqId` closed, by trusting or by **Cancel**. */
	| { t: "trust-dismiss"; reqId: number }
	| ServerAction;

const liveIds = (layout: Layout): string[] => layout.panes.flatMap(view => (view.kind === "live" ? [view.instanceId] : []));

/** `models` without the lists of sessions that left the roster; the same map when none did. */
function liveModels(models: Map<string, ModelList>, hosts: RosterHost[]): Map<string, ModelList> {
	const gone = [...models.keys()].filter(id => !hosts.some(host => host.instanceId === id));
	if (gone.length === 0) return models;
	const next = new Map(models);
	for (const id of gone) next.delete(id);
	return next;
}

/** Each open live session's current roster row, else the one last seen. */
function rememberHosts(prev: Map<string, RosterHost>, hosts: RosterHost[], layout: Layout): Map<string, RosterHost> {
	const next = new Map<string, RosterHost>();
	for (const id of liveIds(layout)) {
		const host = hosts.find(row => row.instanceId === id) ?? prev.get(id);
		if (host) next.set(id, host);
	}
	return next;
}

/** `state` with `next` in its panes. */
function withLayout(state: DashboardState, next: Layout): DashboardState {
	if (hashForLayout(next) === hashForLayout(state.layout)) return state;
	// A view that stays open stays the same object, so its pane can skip the update.
	const layout = { ...next, panes: next.panes.map(view => state.layout.panes.find(pane => sameView(pane, view)) ?? view) };
	const shown = (view: View): boolean => layout.panes.some(pane => sameView(pane, view));
	return {
		...state,
		layout,
		lastHosts: rememberHosts(state.lastHosts, state.hosts, layout),
		starts: dropHidden(state.starts, shown),
	};
}

function withPanes(state: DashboardState, command: PaneCommand): DashboardState {
	const { layout, splits } = changePanes(state, command, state.hosts, state.lastHosts);
	const next = withLayout(state, layout);
	return next.splits === splits ? next : { ...next, splits };
}

/** The route the URL hash names for `state`: the page or session link over the panes, else the panes. */
export const routeOf = (state: Pick<DashboardState, "cover" | "layout">): Route => state.cover ?? { kind: "panes", layout: state.layout };

function writeRoute(state: DashboardState, next: DashboardState, mode: "push" | "replace"): DashboardState {
	const hash = hashForRoute(routeOf(next));
	if (hash === hashForRoute(routeOf(state))) return next;
	return { ...next, historyWrite: { hash, mode } };
}

export function reduce(state: DashboardState, action: Action): DashboardState {
	switch (action.t) {
		case "connected":
			return { ...state, connected: action.connected };
		case "route": {
			const { route } = action;
			if (route.kind !== "panes") return { ...state, cover: route, historyWrite: null };
			const next = withPanes(state, { kind: "history", layout: route.layout });
			return next.cover === null && next.historyWrite === null ? next : { ...next, cover: null, historyWrite: null };
		}
		case "panes": {
			const next = withPanes(state, action.command);
			return writeRoute(state, next.cover === null ? next : { ...next, cover: null }, action.replace ? "replace" : "push");
		}
		case "navigate":
			return writeRoute(state, { ...state, cover: { kind: "page", page: action.page } }, "push");
		case "end-success": {
			const sessionId = state.ending.get(action.instanceId) ?? null;
			const forgotten = sessionId === null ? state : withPanes(state, { kind: "forget-session", sessionId });
			const eligible = new Set(state.hosts.filter(host => !state.ending.has(host.instanceId)).map(host => host.instanceId));
			const layout = endSession(state.layout, action.instanceId, action.listed, eligible);
			const cover = state.cover?.kind === "page" ? state.cover : null;
			return writeRoute(state, { ...withPanes(forgotten, { kind: "edit", layout }), cover }, "push");
		}
		case "start":
			return { ...state, starts: beginStart(state.starts, action.reqId, action.op) };
		case "start-failed": {
			const starts = failStart(state.starts, action.reqId, action.error);
			return starts === state.starts ? state : { ...state, starts };
		}
		case "dismiss-start":
			return { ...state, starts: dismissSettled(state.starts, action.kind) };
		case "end": {
			if (state.ending.has(action.instanceId)) return state;
			const sessionId = state.hosts.find(host => host.instanceId === action.instanceId)?.sessionId ?? state.lastHosts.get(action.instanceId)?.sessionId ?? null;
			return { ...state, ending: new Map(state.ending).set(action.instanceId, sessionId) };
		}
		case "ended": {
			if (!state.ending.has(action.instanceId)) return state;
			const ending = new Map(state.ending);
			ending.delete(action.instanceId);
			return { ...state, ending };
		}
		case "new-session-completions":
			return { ...state, newSessionCompletions: action.completions };
		case "roster": {
			// The roster frame holds both; a paired machine's rows, and their ids, are split off here once.
			const isRemote = (id: string): boolean => splitRemoteId(id) !== null;
			const hosts = applyDelta(state.hosts, action.reset, action.hosts.filter(host => !host.machine), host => host.instanceId, action.removed.filter(id => !isRemote(id))).filter(host => !(host.control.phase === "live" && host.control.readOnly));
			const remoteHosts = applyDelta(state.remoteHosts, action.reset, action.hosts.filter(host => host.machine), host => host.instanceId, action.removed.filter(isRemote));
			// A paired machine's session opens in a pane too, which keeps its row and models like this computer's own.
			const shown = remoteHosts.length > 0 ? [...hosts, ...remoteHosts] : hosts;
			return { ...state, hosts, remoteHosts, rosterError: action.error, lastHosts: rememberHosts(state.lastHosts, shown, state.layout), models: liveModels(state.models, shown) };
		}
		case "past":
			// A sorted copy: sorting applyDelta's list in place would move rows under the index it keeps for the next delta, which then overwrites the wrong row.
			return { ...state, past: applyDelta(state.past, action.reset, action.sessions.map(row => pastOfWire(row, action.home)), session => session.sessionId, action.removed).toSorted(newestPastFirst), listed: true };
		case "started": {
			const starts = settleStart(state.starts, action.reqId, action.result);
			if (starts === state.starts) return state;
			// A session on a paired machine counts in none of this computer's workspaces, so the sidebar stays where it is.
			if (!action.result.ok || splitRemoteId(action.result.instanceId)) return { ...state, starts };
			const { instanceId, workspace } = action.result;
			return { ...state, starts, started: { instanceId, workspace } };
		}
		case "resumed-all": {
			const starts = settleResumeAll(state.starts, action.reqId, action.errors, action.trust);
			return starts === state.starts ? state : { ...state, starts };
		}
		case "usage":
			return { ...state, usage: { plans: action.plans, error: action.error } };
		case "models":
			if (!liveHost(state.hosts, state.remoteHosts, action.instanceId)) return state;
			return { ...state, models: new Map(state.models).set(action.instanceId, { data: { models: action.models }, error: action.error }) };
		case "module":
			return { ...state, modules: { ...state.modules, [action.id]: action.value } };
		case "routines":
			return { ...state, routines: action.routines, held: action.held };
		case "scheduled":
			return { ...state, scheduled: action.sends };
		case "workspaces":
			return { ...state, workspaceList: action.list };
		case "project-trust":
			return { ...state, trustedProjects: action.projects };
		case "trust-dismiss": {
			const starts = dismissTrust(state.starts, action.reqId);
			return starts === state.starts ? state : { ...state, starts };
		}
		case "pins":
			return { ...state, pins: action.sessionIds };
		case "repairs":
			return { ...state, repairs: action.sessionIds };
		case "notices":
			return { ...state, notices: action.list };
		case "merges":
			return { ...state, merges: action.list, newerHeads: action.newerHeads };
		case "review-drafts":
			return { ...state, reviewDrafts: action.list };
		case "threads":
			return { ...state, threads: action.list };
		case "module-change": {
			const modules = changeModuleState(state.modules, action.id, action.change);
			return modules === state.modules ? state : { ...state, modules };
		}
		case "pin": {
			const pins = applyPins(state.pins, action.change);
			return pins === state.pins ? state : { ...state, pins };
		}
		default: {
			const never: never = action;
			return never;
		}
	}
}

/** The state of a page that has just loaded at `route`. */
export function initialState(route: Route, ratios: SplitRatios = DEFAULT_SPLIT_RATIOS): DashboardState {
	return {
		connected: false,
		hosts: [],
		remoteHosts: [],
		rosterError: null,
		past: [],
		listed: false,
		cover: route.kind === "panes" ? null : route,
		layout: route.kind === "panes" ? route.layout : EMPTY_LAYOUT,
		splits: { ratios, groups: [] },
		historyWrite: null,
		lastHosts: new Map(),
		starts: new Map(),
		newSessionCompletions: null,
		started: null,
		usage: null,
		models: new Map(),
		modules: EMPTY_MODULE_STATES,
		routines: [],
		held: null,
		scheduled: [],
		workspaceList: { added: [], hidden: [], order: [] },
		trustedProjects: [],
		pins: [],
		repairs: [],
		notices: [],
		merges: [],
		newerHeads: [],
		reviewDrafts: [],
		threads: [],
		ending: new Map(),
	};
}
