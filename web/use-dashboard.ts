import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ArchiveChange } from "../src/shared/archived";
import type { PinChange } from "../src/shared/pins";
import type { ModuleChanges, StoredModuleId } from "../src/modules";
import type { ClientMsg, ModuleChangeMsg, ServerMsg } from "../src/shared/protocol";
import { conversationView, type View } from "../src/shared/sessions";
import { errorText } from "../src/json";
import { openSocket, trustProject } from "./api";
import { loadingToast, settleToast, toasts } from "./components/toaster";
import { draftOf, draftKey, NEW_DRAFT_KEY, putDraft } from "./composer-drafts";
import { type DashboardState, initialState, reduce, type ServerAction } from "./dashboard-state";
import { applyDictationMessage, dictationDisconnected } from "./dictation";
import { folderName } from "./labels";
import { setJobs } from "./jobs-store";
import { setProgramStatuses } from "./program-statuses-store";
import { Outbox } from "./outbox";
import { applyPaneMessage, retainMedia, retainPanes, retainTrajectories, sendResyncThrough, useShownConversations, useShownMedia, useShownTrajectories } from "./pane-store";
import { applyItems } from "./artifact-requests";
import { DEFAULT_SPLIT_RATIOS, type SplitAxis, type SplitRatios } from "./pane-navigation";
import {
	EMPTY_LAYOUT,
	hashForView,
	type Layout,
	layoutAfterStart,
	type OpenMode,
	openView,
	type Page,
	routeFromHash,
} from "./routing";
import { messageOf, pendingStart, type RefusedStart, type StartKind, type StartOp } from "./starts";
import { adoptPreferences, sendPreferencesThrough, storedNumber, storedPreferences, storeOrRemove } from "./stored-state";
import { flushActivity, installActivity, record, recordAction, viewOf } from "./activity";

const SPLIT_STORAGE_KEYS: Record<SplitAxis, string> = { columns: "omp-agents.split-columns", rows: "omp-agents.split-rows" };

function readSplitRatios(): SplitRatios {
	const read = (axis: SplitAxis): number => storedNumber(SPLIT_STORAGE_KEYS[axis], value => value > 0 && value < 1, DEFAULT_SPLIT_RATIOS[axis]);
	return { columns: read("columns"), rows: read("rows") };
}

const PAGE_ID = crypto.randomUUID();

/** Where an older page kept the pins, in each browser's localStorage, before the server kept them. */
const STORED_PINS_KEY = "omp-agents.pinned-sessions";

/** Hands the server the pins this browser kept, then forgets them; pinning twice pins once, so two windows doing it at once agree. */
function sendStoredPins(ws: WebSocket): void {
	const raw = localStorage.getItem(STORED_PINS_KEY);
	if (raw === null) return;
	let stored: unknown = null;
	try {
		stored = JSON.parse(raw);
	} catch {
	}
	const sessionIds = Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string" && id !== "") : [];
	if (sessionIds.length > 0) ws.send(JSON.stringify({ t: "pin", change: { op: "pin", sessionIds } } satisfies ClientMsg));
	localStorage.removeItem(STORED_PINS_KEY);
}

/** Dashboard state plus the ways the page talks back. */
export interface Dashboard {
	state: DashboardState;
	/** The page covering the panes; `null` while the panes show. */
	page: Page | null;
	send: (msg: ClientMsg) => void;
	/**
	 * Send `msg` and settle once the server has handled it: rejects with the server's error, or at once while
	 * disconnected. It waits across a reconnect, which sends it again for the server to answer, never to run twice.
	 */
	request: (msg: ClientMsg) => Promise<void>;
	/** End live session `instanceId`, which counts as ending until the server answers; rejects with why it could not. */
	end: (instanceId: string, listed: string[]) => Promise<void>;
	/** Select a session and its remembered split, or explicitly edit the current split. */
	open: (view: View, mode: OpenMode) => void;
	focus: (index: number) => void;
	/** Show `layout`, as a new history entry. */
	show: (layout: Layout) => void;
	close: (index: number) => void;
	resize: (axis: SplitAxis, ratio: number) => void;
	/** Show `page` over the panes, as a new history entry. */
	navigate: (page: Page) => void;
	/** Where the New conversation draft, which the home shows, starts. */
	newSession: NewSessionTarget;
	/** Show the home's New conversation draft on `at`, else in the default directory and no project, clearing a failed start's error; its text stays as it was. */
	openNewSession: (at?: Partial<Omit<NewSessionTarget, "failed" | "opened">>) => void;
	/** Forget the error of a failed start of `kind`. */
	dismissStart: (kind: StartKind) => void;
	/**
	 * Start a session; it opens in the focused pane once ready, and a resumed one in the pane of the past session it
	 * continues. A quick action's session runs in the background, and the page stays where it is. A **Resume all** shows
	 * each session it resumes live in the pane that shows it. A new session shows as a loading toast while omp starts, and
	 * when it fails to start, the home's New conversation draft gets its text back with the reason.
	 */
	start: (op: StartOp) => void;
	/** Change stored module `id`'s state, all of `change` or none of it, which shows at once and reaches the server and every other window; settles once the server has handled it, and rejects with the server's error. */
	changeModule: <I extends StoredModuleId>(id: I, change: ModuleChanges[I]) => Promise<void>;
	/** Pin or unpin sessions, which shows at once and reaches the server, on the next socket while none is open, and every other window. */
	changePins: (change: PinChange) => void;
	/** Archive or unarchive conversations, here at once and on the server. */
	changeArchived: (change: ArchiveChange) => void;
	/** Trust the pieces `refused` asks about, then send its start again, which replaces it; rejects with why the trust could not be saved. */
	trustAndStart: (refused: RefusedStart) => Promise<void>;
	/** Close the trust dialog of start `reqId`, leaving its error showing. */
	dismissTrust: (reqId: number) => void;
}

/** Where the New conversation draft starts: its directory, `null` for the default, and the project and the steps of it the session joins. */
export interface NewSessionTarget {
	cwd: string | null;
	projectId: string | null;
	stepIds: string[];
	/** The start of this draft that failed, by `reqId`: the draft shows its reason and opens on its images and picks; `null` for none. */
	failed: number | null;
	/** Counts the draft's openings; each opens it afresh, on its stored text. */
	opened: number;
}

/** Live dashboard state over the server's WebSocket; the panes live in the URL hash. */
export function useDashboard(): Dashboard {
	const [state, dispatch] = useReducer(reduce, null, () => initialState(routeFromHash(location.hash), readSplitRatios()));
	const socketRef = useRef<WebSocket | null>(null);
	const layoutRef = useRef(state.layout);
	layoutRef.current = state.layout;
	// What the page asked to start when the last answer was rendered; a server answer finds its start here before the render that settles it.
	const startsRef = useRef(state.starts);
	startsRef.current = state.starts;
	const page = state.cover?.kind === "page" ? state.cover.page : null;
	const shownConversations = useShownConversations();
	const watched = useMemo<View[]>(() => {
		if (page) return shownConversations;
		const panes = new Set(state.layout.panes.map(hashForView));
		return [...state.layout.panes, ...shownConversations.filter(view => !panes.has(hashForView(view)))];
	}, [page, shownConversations, state.layout.panes]);
	const watchedRef = useRef(watched);
	watchedRef.current = watched;
	const shownTrajectories = useShownTrajectories();
	const shownMedia = useShownMedia();
	// A Trajectory, and an Overview's images, stream only while their pane does.
	const trajectories = useMemo(() => {
		const shown = new Set(watched.map(hashForView));
		return shownTrajectories.filter(view => shown.has(hashForView(view)));
	}, [watched, shownTrajectories]);
	const media = useMemo(() => {
		const shown = new Set(watched.map(hashForView));
		return shownMedia.filter(view => shown.has(hashForView(view)));
	}, [watched, shownMedia]);
	const trajectoriesRef = useRef(trajectories);
	trajectoriesRef.current = trajectories;
	const mediaRef = useRef(media);
	mediaRef.current = media;

	const send = useCallback((msg: ClientMsg) => {
		const ws = socketRef.current;
		if (ws?.readyState !== WebSocket.OPEN) return;
		ws.send(JSON.stringify(msg));
		recordAction(msg);
	}, []);

	const [outbox] = useState(() => new Outbox(() => socketRef.current, recordAction));
	const request = useCallback((msg: ClientMsg) => outbox.request(msg), [outbox]);
	// A change to the user's data waits for the socket rather than being lost while it is closed; a failure is logged, since the server's list then wins.
	const write = useCallback(
		(msg: ClientMsg) => {
			const done = outbox.write(msg);
			done.catch((error: unknown) => console.error(`The server did not take a ${msg.t} change:`, error));
			return done;
		},
		[outbox],
	);

	useEffect(() => installActivity({ connected: () => socketRef.current?.readyState === WebSocket.OPEN, send: batch => request(batch) }), [request]);
	useEffect(() => sendPreferencesThrough(change => send({ t: "preference", change })), [send]);
	useEffect(() => sendResyncThrough(view => send({ t: "resync", view })), [send]);
	const view = viewOf(state.cover, state.layout);
	useEffect(() => record("view", view), [view]);

	const end = useCallback(
		async (instanceId: string, listed: string[]) => {
			dispatch({ t: "end", instanceId });
			try {
				await request({ t: "end", instanceId });
				dispatch({ t: "end-success", instanceId, listed });
			} finally {
				dispatch({ t: "ended", instanceId });
			}
		},
		[request],
	);

	const show = useCallback((layout: Layout) => dispatch({ t: "panes", command: { kind: "edit", layout } }), []);
	const navigate = useCallback((next: Page) => dispatch({ t: "navigate", page: next }), []);
	const replace = useCallback((layout: Layout) => dispatch({ t: "panes", command: { kind: "edit", layout }, replace: true }), []);
	const open = useCallback((view: View, mode: OpenMode) => dispatch({ t: "panes", command: { kind: "select", view, mode } }), []);
	const focus = useCallback((index: number) => replace({ ...layoutRef.current, focus: index }), [replace]);
	const close = useCallback((index: number) => dispatch({ t: "panes", command: { kind: "close", index } }), []);
	const resize = useCallback((axis: SplitAxis, ratio: number) => dispatch({ t: "panes", command: { kind: "resize", axis, ratio } }), []);

	useLayoutEffect(() => {
		const write = state.historyWrite;
		if (!write || location.hash === write.hash) return;
		const url = write.hash || location.pathname + location.search;
		if (write.mode === "replace") history.replaceState(null, "", url);
		else history.pushState(null, "", url);
	}, [state.historyWrite]);

	useEffect(() => {
		for (const axis of ["columns", "rows"] as const) storeOrRemove(SPLIT_STORAGE_KEYS[axis], String(state.splits.ratios[axis]), String(DEFAULT_SPLIT_RATIOS[axis]));
	}, [state.splits.ratios]);

	useEffect(() => {
		// A start's answer settles it, then the panes follow the start as it was before.
		const answer = (msg: ServerAction, layout: Layout | null): void => {
			dispatch(msg);
			if (layout) show(layout);
		};
		let retryMs = 500;
		let timer: number | undefined;
		let disposed = false;
		/** The build of the server the page first reached; a later socket that reaches another build reloads the page into it. */
		let build: string | null = null;
		const connect = (): void => {
			const ws = openSocket(`/ws?page=${PAGE_ID}`);
			socketRef.current = ws;
			ws.onopen = () => {
				retryMs = 500;
				dispatch({ t: "connected", connected: true });
				ws.send(JSON.stringify({ t: "watch", views: watchedRef.current, trajectories: trajectoriesRef.current, media: mediaRef.current } satisfies ClientMsg));
				outbox.resume(ws);
				flushActivity();
			};
			ws.onmessage = event => {
				const msg = JSON.parse(String(event.data)) as ServerMsg;
				switch (msg.t) {
					case "build":
						if (build !== null && build !== msg.id) location.reload();
						build = msg.id;
						return;
					case "items":
						applyItems(msg);
						return;
					case "work":
					case "media":
					case "turns":
					case "withdrawn":
						applyPaneMessage(msg);
						return;
					case "completions":
						if (msg.scope.kind === "view") applyPaneMessage({ ...msg, scope: msg.scope });
						else dispatch({ t: "new-session-completions", completions: { reqId: msg.reqId, items: msg.items, error: msg.error } });
						return;
					case "started": {
						const start = pendingStart(startsRef.current, msg.reqId);
						if (start && msg.result.ok) {
							const { op } = start;
							// A fork's composer opens on the prompt it branched at, or the suggested prompt that forked it, to edit.
							// It is written before `answer` shows the layout, which mounts the fork's composer.
							const forkDraft = op.kind === "fork" ? (op.draft ?? (op.point.prefill ? msg.result.prompt : undefined)) : undefined;
							if (forkDraft) putDraft(draftKey(conversationView(msg.result.sessionId)), forkDraft);
						}
						answer(msg, start && msg.result.ok ? layoutAfterStart(layoutRef.current, start.op, msg.result.sessionId) : null);
						return;
					}
					case "moved":
						answer(msg, null);
						return;
					case "roster":
					case "past":
					case "usage":
					case "models":
					case "module":
					case "routines":
					case "scheduled":
					case "workspaces":
					case "project-trust":
					case "notices":
					case "merges":
					case "review-drafts":
					case "threads":
						dispatch(msg);
						return;
					case "done":
						outbox.settle(msg.ack, msg.error);
						return;
					case "jobs":
						setJobs(msg.jobs);
						return;
					case "program-statuses":
						setProgramStatuses(msg.list);
						return;
					case "dictation":
						applyDictationMessage(msg);
						return;
					case "pins":
						dispatch(msg);
						sendStoredPins(ws);
						return;
					case "archived":
						dispatch(msg);
						return;
					case "preferences":
						// A server that keeps none yet, as after an upgrade, takes what this browser kept; the first page to seed wins.
						if (msg.values === null) ws.send(JSON.stringify({ t: "preference", change: { op: "seed", values: storedPreferences() } } satisfies ClientMsg));
						else adoptPreferences(msg.values);
						return;
					default: {
						const never: never = msg;
						return never;
					}
				}
			};
			ws.onclose = () => {
				if (disposed) return;
				dictationDisconnected();
				dispatch({ t: "connected", connected: false });
				timer = window.setTimeout(connect, retryMs);
				retryMs = Math.min(retryMs * 2, 5000);
			};
		};
		connect();
		return () => {
			disposed = true;
			clearTimeout(timer);
			socketRef.current?.close();
		};
	}, [show, outbox]);

	useEffect(() => {
		const onHash = (): void => dispatch({ t: "route", route: routeFromHash(location.hash) });
		window.addEventListener("hashchange", onHash);
		return () => window.removeEventListener("hashchange", onHash);
	}, []);

	// A `#session/<id>` link opens where that session runs, once the server has listed the sessions.
	const sessionLink = state.cover?.kind === "session" ? state.cover.sessionId : null;
	useEffect(() => {
		if (sessionLink === null || !state.listed) return;
		replace(openView(layoutRef.current, conversationView(sessionLink), "replace"));
	}, [sessionLink, state.listed, replace]);

	// Declared before the watch, so a view's data is kept when its transcript arrives.
	useEffect(() => retainPanes([...state.layout.panes, ...watched]), [watched, state.layout.panes]);
	useEffect(() => retainTrajectories(trajectories), [trajectories]);
	useEffect(() => retainMedia(media), [media]);

	useEffect(() => {
		send({ t: "watch", views: watched, trajectories, media });
	}, [send, watched, trajectories, media]);

	const dismissStart = useCallback((kind: StartKind) => dispatch({ t: "dismiss-start", kind }), []);

	const [newSession, setNewSession] = useState<NewSessionTarget>({ cwd: null, projectId: null, stepIds: [], failed: null, opened: 0 });
	// The home is the New conversation draft: no page over the panes but Get started's dialog, and no pane.
	const onHome = (state.cover === null || page?.kind === "get-started") && state.layout.panes.length === 0;
	const onHomeRef = useRef(onHome);
	onHomeRef.current = onHome;
	const openNewSession = useCallback((at?: Partial<Omit<NewSessionTarget, "failed" | "opened">>) => {
		dispatch({ t: "dismiss-start", kind: "new" });
		setNewSession(prev => ({ cwd: at?.cwd ?? null, projectId: at?.projectId ?? null, stepIds: at?.stepIds ?? [], failed: null, opened: prev.opened + 1 }));
		if (!onHomeRef.current) dispatch({ t: "panes", command: { kind: "edit", layout: EMPTY_LAYOUT } });
	}, []);

	const nextReqId = useRef(0);
	/** The new sessions still starting, by `reqId`, each with its loading toast; `null` once the trust dialog took over from it. */
	const newStarts = useRef(new Map<number, string | null>());
	const start = useCallback(
		(op: StartOp) => {
			const reqId = nextReqId.current++;
			dispatch({ t: "start", reqId, op });
			// The New conversation draft empties as it sends, and omp can take a while to start on a busy computer, so a toast shows it starting.
			if (op.kind === "new") newStarts.current.set(reqId, loadingToast({ title: `Starting a session in ${folderName(op.cwd) ?? op.cwd}` }));
			request(messageOf(op, reqId)).catch((error: unknown) => dispatch({ t: "start-failed", reqId, error: errorText(error) }));
		},
		[request],
	);
	useEffect(() => {
		for (const [reqId, toast] of newStarts.current) {
			const settled = state.starts.get(reqId);
			if (settled?.phase === "starting") continue;
			if (settled?.phase === "failed" && settled.trust) {
				// The trust dialog asks first: trusting sends the start again, and closing the dialog leaves this failure to settle here.
				if (toast !== null) toasts.dismiss(toast);
				newStarts.current.set(reqId, null);
				continue;
			}
			newStarts.current.delete(reqId);
			// It started and its session opens, or a later start replaced its failure.
			if (settled?.phase !== "failed" || settled.op.kind !== "new") {
				if (toast !== null) toasts.dismiss(toast);
				continue;
			}
			const op = settled.op;
			// Another draft took its place since: the reason shows in the toast rather than over that draft.
			const taken = draftOf(NEW_DRAFT_KEY) !== null;
			if (!taken) {
				putDraft(NEW_DRAFT_KEY, op.prompt);
				setNewSession(prev => ({ cwd: op.machine === null ? op.cwd : null, projectId: op.projectId, stepIds: op.stepIds, failed: reqId, opened: prev.opened + 1 }));
			}
			// Off the home, the toast says why, and the draft waits there with the text.
			if (taken || !onHomeRef.current) {
				const text = { title: "Could not start the session", description: settled.error };
				if (toast === null) toasts(text);
				else settleToast(toast, text);
				continue;
			}
			if (toast !== null) toasts.dismiss(toast);
		}
	}, [state.starts]);
	const changeModule = useCallback(
		<I extends StoredModuleId>(id: I, change: ModuleChanges[I]) => {
			// TypeScript cannot tie a generic `id` to its own change within the union of messages.
			const msg = { t: "module-change", id, change } as ModuleChangeMsg;
			dispatch(msg);
			return write(msg);
		},
		[write],
	);
	const changePins = useCallback(
		(change: PinChange) => {
			dispatch({ t: "pin", change });
			void write({ t: "pin", change });
		},
		[write],
	);
	const changeArchived = useCallback(
		(change: ArchiveChange) => {
			dispatch({ t: "archive", change });
			void write({ t: "archive", change });
		},
		[write],
	);
	const dismissTrust = useCallback((reqId: number) => dispatch({ t: "trust-dismiss", reqId }), []);
	const trustAndStart = useCallback(
		async ({ op, trust }: RefusedStart) => {
			await trustProject(trust, op.kind === "new" ? op.machine : null);
			start(op);
		},
		[start],
	);

	return { state, page, send, request, end, open, focus, show, close, resize, navigate, newSession, openNewSession, dismissStart, start, changeModule, changePins, changeArchived, trustAndStart, dismissTrust };
}
