import { type KeyboardEvent, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { splitRemoteId } from "../../src/shared/machines";
import type { ModelOption } from "../../src/shared/models";
import type { Delivery, LiveView, RosterHost } from "../../src/shared/sessions";
import type { ContextAction } from "../../src/shared/session-controls";
import type { ChangedFile } from "../../src/shared/transcript";
import type { Workspace } from "../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { InputMessage } from "@/components/ui/input-message";
import { MessageScrollerProvider, useMessageScroller } from "@/components/ui/message-scroller";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { liveDraftKey, useComposerDraft, useComposerFiles } from "../composer-drafts";
import { clearPinned, restorePinned, usePinnedComments, withPinned } from "../pinned-comments";
import { folderName } from "../labels";
import { type LinkSession, LinkSessionContext, serverAdvice } from "../local-pages";
import { useChangedFiles, useComposerData, useNextFurther, useNextSuggestions, useNextUnverified } from "../pane-store";
import { presentNotice } from "../notice-model";
import type { ModelList } from "../reads";
import { isPrivateHost } from "../sessions";
import { type ShortcutHandler, shortcutKeys, shortcutLabels, useShortcuts } from "../shortcuts";
import type { StartOf } from "../starts";
import type { ForkPoint } from "../transcript-view";
import { useAction } from "../use-action";
import type { Dashboard } from "../use-dashboard";
import type { ScheduleWhen } from "../scheduled-model";
import { useCompletion } from "./completion-popup";
import { blockedShortcut, ComposerEditor, ComposerNote, DirectoryLabel, EmptyConversation } from "./composer";
import { QueuedMessages, useQueue } from "./composer-queue";
import { PinnedCommentsRow } from "./pinned-comments";
import { useSuggestions } from "./composer-suggestions";
import type { PromptEditorHandle } from "./prompt-editor";
import { ContextRing, ContextRingMenu } from "./context-ring";
import { ConversationHeader } from "./conversation-header";
import { BatteryNoticeContext, useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { ATTACH_ACCEPT, AttachButton, usePromptAttachments } from "./prompt-attachments";
import type { ModelMenuOpen } from "./model-picker";
import { ModelSlot } from "./model-slot";
import { ScheduleButton, ScheduledMessages, scheduleBlocked, useScheduleSend } from "./scheduled";
import { deliveryOf, type Subject, subjectOf } from "./subject";
import { SessionQuestion, SessionQuestionCard } from "./session-question";
import { Trajectory } from "./trajectory";
import { NOTICE_TONE, Transcript, type TranscriptThreads } from "./transcript";
import { DirectoryPicker } from "./workspace-picker";

const STEER_KEYS = shortcutKeys("steer");

/** The changed files before the server sent any, one array so the composer's menu is not rebuilt for it. */
const NO_FILES: ChangedFile[] = [];

interface ConversationProps {
	view: LiveView;
	/** Current roster row, or `null` once the session has left the roster. */
	host: RosterHost | null;
	/** Last known row, for the header after the session ended. */
	lastHost: RosterHost | null;
	fork: StartOf<"fork"> | null;
	onFork: (itemId: string, point: ForkPoint, draft?: string) => void;
	/** Its replies' threads; omitted where the view cannot have threads, as for a subagent. */
	threads?: TranscriptThreads;
	/** The last model list the server sent for this session; nothing while none has arrived. */
	models: ModelList;
	send: Dashboard["send"];
	/** End running session `instanceId`, as the header's End session and its shortcut do. */
	onEnd: (instanceId: string) => void;
	/** Header controls the page adds, such as closing a split pane. */
	actions?: ReactNode;
	/** A control the page puts right after the title, such as the trajectory switch. */
	titleAction?: ReactNode;
	/** Show its turns in place of its transcript; the composer stays. */
	trajectory: boolean;
	/** Whether this is the focused pane, the one session shortcuts act on. */
	focused: boolean;
	/** The workspaces, as {@link listWorkspaces} lists them, which the directory picker offers. */
	workspaces: Workspace[];
	/** Draw the session's header, with End session and its shortcut; the details sidebar draws none. */
	header: boolean;
	/** The composer's placeholder while the session waits on a message, in place of "Message this session…". */
	placeholder?: string;
}

/** A strip under the header of a session running here, while this computer runs on its battery: how much is left, and what happens once it runs out. */
function BatteryStrip() {
	const notice = useContext(BatteryNoticeContext);
	if (notice === null) return null;
	const { headline, preview } = presentNotice(notice, notice.at);
	return (
		<p role="status" className={cn("border-b border-border px-6 py-2 text-xs tabular-nums", NOTICE_TONE.warning)}>
			{headline}. {preview}
		</p>
	);
}

/** One live session or subagent: header, live transcript, composer. Keyed by view: its draft is kept per view, in this browser, while queues and scroll reset per view. */
export function Conversation(props: ConversationProps) {
	return (
		<MessageScrollerProvider autoScroll>
			<LiveConversation {...props} />
		</MessageScrollerProvider>
	);
}

function placeholderOf({ writable, working, followUps, agent, phase }: Subject, idle = "Message this session…"): string {
	if (!writable) return phase.phase === "live" && agent && !agent.canMessage ? "This subagent cannot be messaged." : "Messaging is unavailable for this view.";
	if (working) {
		const target = agent ? "this subagent" : "the running turn";
		return followUps ? `Queue a follow-up… ${STEER_KEYS} steers ${target} now` : `Steer ${target}…`;
	}
	if (agent) return agent.status === "parked" ? "Message to revive this subagent…" : "Message this subagent…";
	return idle;
}

function LiveConversation({
	view,
	host,
	lastHost,
	fork,
	onFork,
	threads,
	models,
	send,
	onEnd,
	actions,
	titleAction,
	trajectory,
	focused,
	workspaces,
	header,
	placeholder,
}: ConversationProps) {
	const { scrollToEnd } = useMessageScroller();
	const editorRef = useRef<PromptEditorHandle>(null);
	const pickFiles = useRef<(accept?: string) => void>(null);
	const { completions, withdrawn } = useComposerData(view);
	const changed = useChangedFiles(view) ?? NO_FILES;
	const draftKey = liveDraftKey(view);
	const [draft, setDraft] = useComposerDraft(draftKey, "");
	const pinned = usePinnedComments(draftKey);
	const [modelsOpen, setModelsOpen] = useState<ModelMenuOpen | null>(null);
	const [directoriesOpen, setDirectoriesOpen] = useState(false);
	const [scheduleOpen, setScheduleOpen] = useState(false);
	const [contextOpen, setContextOpen] = useState(false);
	// What 1 to 9 do on the question card while they pick its options, which the empty composer answers with too.
	const answerKeys = useRef<ShortcutHandler | null>(null);
	const subject = subjectOf(view, host, lastHost);
	const { shown, agent, writable, working, requests, shell } = subject;
	const attachments = usePromptAttachments(subject.images);
	useComposerFiles(writable ? liveDraftKey(view) : null, file => attachments.onFilesChange([...attachments.files, file]));

	const session = subject.kind === "session";
	const switchable = subject.kind === "session" ? subject.switchable : null;
	const thinking = shown?.thinkingLevel ?? null;
	const instanceId = view.instanceId;
	// A paired machine's session takes prompts, answers, and stops through this computer; what starts or schedules here, forks, threads, moves, and scheduled sends, stays this computer's own.
	const here = splitRemoteId(instanceId) === null;
	const { request } = useDashboardActions();
	const { connected } = useDashboardStatus();
	const advice = serverAdvice(host, lastHost);
	// The session itself starts a server again, also from a subagent's conversation, which may take no message.
	const linkSession = useMemo((): LinkSession => (advice === null ? { view: { kind: "live", instanceId, agentId: null }, request } : { advice }), [advice, instanceId, request]);
	const scheduleSend = useScheduleSend();
	const editPrompt = useCallback((entryId: string, text: string) => request({ t: "edit-prompt", instanceId, entryId, text }), [instanceId, request]);
	const completion = useCompletion({
		editorRef,
		draft,
		setDraft,
		completions,
		onComplete: (reqId, text, cursor) => send({ t: "complete", reqId, scope: { kind: "live", view }, text, cursor }),
		composer: { sessionId: shown?.sessionId ?? null, changed, categories: null },
	});

	const stop = useAction((reqId: number) => request({ t: "interrupt", reqId, view }), "Could not stop the turn");
	const modelChange = useAction((model: ModelOption, level: string | null) => request({ t: "set-model", instanceId, model, thinking: level }), "Could not switch the model");
	const thinkingChange = useAction((level: string) => request({ t: "set-thinking", instanceId, level }), "Could not change the thinking level");
	const fastChange = useAction((enabled: boolean) => request({ t: "set-fast", instanceId, enabled }), "Could not switch fast mode");
	const advisorChange = useAction((enabled: boolean) => request({ t: "set-advisor", instanceId, enabled }), "Could not switch the advisor");
	const contextAction = useAction((action: ContextAction) => request({ t: "context", instanceId, action }), "Could not change the context");
	const autoCompaction = useAction((enabled: boolean) => request({ t: "set-auto-compaction", instanceId, enabled }), "Could not switch auto-compact");
	const switching = (!!switchable && switchable.switching) || modelChange.pending || thinkingChange.pending || fastChange.pending || advisorChange.pending;
	// The trigger reads a pick at once while it is sent; a refusal toasts and the trigger falls back to what omp reports.
	const picked = {
		model: modelChange.state.kind === "pending" ? `${modelChange.state.args[0].provider}/${modelChange.state.args[0].id}` : null,
		thinking: thinkingChange.state.kind === "pending" ? thinkingChange.state.args[0] : modelChange.state.kind === "pending" ? modelChange.state.args[1] : null,
	};
	const prefixDraft = (text: string, { newline = true, selectEnd = false } = {}): void => {
		setDraft(current => current ? `${text}${newline ? "\n" : ""}${current}` : text);
		requestAnimationFrame(() => {
			editorRef.current?.focus();
			if (selectEnd) editorRef.current?.select(Number.POSITIVE_INFINITY);
		});
	};
	const restoreDraft = (text: string): void => prefixDraft(text);
	const focusContextCommand = (command: string): void => prefixDraft(command, { newline: false, selectEnd: true });
	const { queued, take, interrupt } = useQueue({
		waiting: subject.queue,
		withdrawn,
		dequeue: (reqId, queue, text) => send({ t: "dequeue", reqId, view, queue, text }),
		interrupt: stop.run,
		restore: messages => {
			restoreDraft(messages.map(message => message.text).join("\n"));
			attachments.restore(messages.flatMap(message => message.images));
		},
	});
	// The focused pane's composer takes the keyboard once it can be typed in: when the view opens, and when it goes live, not when focus moves.
	const focusedNow = useRef(focused);
	focusedNow.current = focused;
	useEffect(() => {
		if (focusedNow.current && writable) editorRef.current?.focus();
	}, [writable]);

	const submit = (text: string, delivery: Delivery): void => {
		completion.close();
		setDraft("");
		clearPinned(draftKey);
		scrollToEnd();
		void attachments.take(
			withPinned(text, pinned),
			(prompt, images) => request({ t: "prompt", view, text: prompt, images, delivery }),
			() => {
				setDraft(current => current || text);
				restorePinned(draftKey, pinned);
			},
		);
	};
	const sendText = (text: string): void => {
		if (blockedShortcut(text, shell) === null) submit(text, deliveryOf(subject));
	};

	const directCommand = blockedShortcut(draft, shell);
	const steerable = writable && (draft.trim() !== "" || attachments.files.length > 0 || pinned.length > 0) && !directCommand;
	const steerDraft = (): void => submit(draft.trim(), "steer");
	const sessionId = session ? (shown?.sessionId ?? null) : null;
	/** The session whose scheduled sends this pane shows and adds to, none on a paired machine. */
	const scheduledId = here ? sessionId : null;
	const schedule = useAction(async (when: ScheduleWhen) => {
		const text = draft.trim();
		if (sessionId === null) return;
		await scheduleSend({ kind: "message", sessionId, text }, when);
		setDraft(current => (current.trim() === text ? "" : current));
	}, "Could not schedule the message");
	// What the finished turn suggests sending next, offered once nothing else waits on the user. Filtered to none the composer would hold back.
	const turnSuggestions = useNextSuggestions(view, working);
	const turnFurther = useNextFurther(view, working);
	const unverified = useNextUnverified(view, working);
	// The transcript's spot under the last reply, where the list renders through a portal, so the memoized transcript does not render again for each keystroke.
	const [suggestionSlot, setSuggestionSlot] = useState<HTMLDivElement | null>(null);
	const suggestions = useSuggestions({
		prompts: writable && requests.length === 0 && !trajectory ? turnSuggestions.filter(text => blockedShortcut(text, shell) === null) : [],
		further: writable && requests.length === 0 && !trajectory ? turnFurther.filter(text => blockedShortcut(text, shell) === null) : [],
		draft,
		unverified,
		onSend: sendText,
		onFill: text => {
			completion.onValueChange(text);
			requestAnimationFrame(() => editorRef.current?.select(Number.POSITIVE_INFINITY));
		},
	});
	const focusComposer = (): boolean => {
		const editor = editorRef.current;
		if (!editor?.editable()) return false;
		editor.focus();
		return true;
	};

	// The list refreshes on every open, whether a click or the model shortcut opened the menu.
	const openModels = (open: ModelMenuOpen | null): void => {
		if (open !== null && modelsOpen === null) send({ t: "list-models", instanceId: view.instanceId });
		setModelsOpen(open);
	};
	// omp's `/move` refuses while a turn runs, a turn waiting on a question included.
	const movable = switchable?.status === "idle";

	const onComposerKey = useShortcuts({
		attachFiles: () => {
			if (!writable || !pickFiles.current) return false;
			pickFiles.current();
		},
		// The text field's own keys, so they need no focused pane.
		steer: () => {
			if (!steerable) return false;
			steerDraft();
		},
		// On the empty composer, the server stops the turn if omp still holds a steer, so omp runs it now.
		deliverSteer: () => {
			if (!session || !writable || !working || draft.trim() !== "" || attachments.files.length > 0) return false;
			send({ t: "flush", instanceId: view.instanceId });
		},
		...(focused
			? {
					interrupt: () => {
						if (!session || !writable || !working || stop.pending) return false;
						interrupt();
					},
					// As ↑ edits the last message in a chat app; with a draft, ↑ keeps moving the caret.
					dequeue: () => {
						if (draft !== "") return false;
						// omp takes back its last steer before its last follow-up.
						return take(queued.findLast(entry => entry.queue === "steering") ?? queued.at(-1), true);
					},
					model: () => {
						if (!switchable) return false;
						openModels("models");
					},
					directory: () => {
						if (!movable) return false;
						setDirectoriesOpen(open => !open);
					},
					thinking: () => {
						const levels = switching ? [] : switchable?.thinkingLevels ?? [];
						if (levels.length === 0) return false;
						thinkingChange.run(levels[(levels.indexOf(thinking ?? "") + 1) % levels.length]);
					},
					// The question card's digits, from the composer too while it holds no draft, so typing a number into a message stays text.
					answer: key => {
						if (draft !== "" || attachments.files.length > 0 || !answerKeys.current) return false;
						return answerKeys.current(key);
					},
					sendLater: () => {
						if (scheduledId === null || !writable || !connected || scheduleBlocked(draft, attachments.files.length) !== null) return false;
						setScheduleOpen(true);
					},
					compactContext: () => {
						if (!session || !switchable || !shown?.context) return false;
						setContextOpen(true);
					},
					focusComposer,
				}
			: {}),
	});
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
		if (completion.onMenuKeyDown(event)) return;
		onComposerKey(event);
		if (!event.defaultPrevented) suggestions.onKeyDown(event);
		if (!event.defaultPrevented && event.key === "Escape") {
			event.currentTarget.blur();
			event.preventDefault();
		}
	};
	const cwdDisplay = shown?.cwdDisplay;
	// Kept across renders, so the memoized transcript does not render again for each keystroke in the composer.
	const empty = useMemo(
		() =>
			session && writable && cwdDisplay !== undefined ? (
				<EmptyConversation title="No messages yet">
					omp is running in {folderName(cwdDisplay) ?? cwdDisplay}. Send a message to start its first turn.
				</EmptyConversation>
			) : undefined,
		[session, writable, cwdDisplay],
	);
	// A private session leaves nothing behind, so nothing may fork it or start a thread on it.
	const isPrivate = isPrivateHost(shown);
	const branches = here && !isPrivate;

	const page = (
		<div className="@container/conversation flex h-full min-h-0 flex-1 flex-col">
			{header && <ConversationHeader view={view} subject={subject} onEnd={onEnd} actions={actions} titleAction={titleAction} />}
			{header && here && <BatteryStrip />}
			{trajectory ? (
				<Trajectory view={view} />
			) : (
				<LinkSessionContext.Provider value={linkSession}>
					<Transcript view={view} working={working} fork={fork} onFork={branches ? onFork : undefined} onEdit={switchable ? editPrompt : undefined} empty={empty} threads={branches ? threads : undefined} suggestionSlot={setSuggestionSlot} />
				</LinkSessionContext.Provider>
			)}
			{suggestionSlot && createPortal(suggestions.list, suggestionSlot)}
			<div className="conversation-lane relative px-3 pb-3">
				<SessionQuestionCard view={view} requests={requests} shortcuts={focused} answerKeys={answerKeys} />
				{completion.popup}
				<ComposerEditor value={editorRef}>
					<InputMessage
						editorRef={editorRef}
						filePickerRef={pickFiles}
						value={draft}
						onValueChange={completion.onValueChange}
						editorProps={{
							...completion.editorProps,
							"aria-activedescendant": completion.editorProps["aria-activedescendant"] ?? suggestions.activeId,
							onKeyDown,
							onBlur: suggestions.onBlur,
							onPaste: writable ? attachments.onPaste : undefined,
						}}
						onSend={sendText}
						sendable={pinned.length > 0}
						leftSlot={
							<>
								{shown &&
									(switchable && here ? (
										<DirectoryPicker
											cwd={shown.cwdDisplay}
											workspaces={workspaces}
											disabled={!movable}
											tooltip={movable ? shown.cwdDisplay : `${shown.cwdDisplay} · Move the session once the turn ends`}
											shortcut="directory"
											open={directoriesOpen}
											onOpenChange={setDirectoriesOpen}
											onPick={dir => send({ t: "prompt", view, text: `/move ${dir}`, images: [], delivery: "steer" })}
											control="composer.directory"
										/>
									) : (
										<DirectoryLabel cwd={shown.cwdDisplay} />
									))}
								<ModelSlot
									subject={subject}
									models={models}
									open={modelsOpen}
									onOpenChange={openModels}
									switching={switching}
									picked={picked}
									onSetModel={modelChange.run}
									onSetThinking={thinkingChange.run}
									onSetFast={fastChange.run}
									onSetAdvisor={advisorChange.run}
								/>
							</>
						}
						files={writable ? attachments.files : undefined}
						onFilesChange={writable ? attachments.onFilesChange : undefined}
						accept={ATTACH_ACCEPT}
						rightSlot={({ openFilePicker }) => (
							<>
								{working && subject.followUps && steerable && (
									<Tooltip content={`Steer ${agent ? "the subagent" : "the running turn"} now instead of queueing`} shortcut={shortcutLabels("steer")} side="top">
										<Button variant="ghost" size="sm" onClick={steerDraft}>
											Send now
										</Button>
									</Tooltip>
								)}
								{session && shown?.context && (switchable ? (
									<ContextRingMenu
										context={shown.context}
										compaction={switchable.compaction}
										working={working}
										pending={contextAction.pending}
										autoPending={autoCompaction.pending}
										onAction={contextAction.run}
										onAutoChange={autoCompaction.run}
										onFocus={focusContextCommand}
										open={contextOpen}
										onOpenChange={setContextOpen}
									/>
								) : <ContextRing context={shown.context} />)}
								{scheduledId !== null && writable && (
									<ScheduleButton trigger="clock" draft={draft} files={attachments.files.length} disabled={!connected} pending={schedule.pending} onSchedule={schedule.run} open={scheduleOpen} onOpenChange={setScheduleOpen} />
								)}
								{writable && <AttachButton onClick={() => openFilePicker()} />}
							</>
						)}
						placeholder={placeholderOf(subject, placeholder)}
						disabled={!writable}
						status={working ? "streaming" : "idle"}
						onStop={session ? interrupt : undefined}
						stopping={stop.pending}
						stopShortcut={shortcutLabels("interrupt")}
						sendLabel={working && subject.followUps ? "Queue a follow-up" : `${working ? "Steer" : "Send to"} ${agent ? "subagent" : "session"}`}
						beforeEditor={
							<>
								<ScheduledMessages sessionId={scheduledId} onEdit={restoreDraft} />
								<QueuedMessages
									entries={queued}
									onSendNow={entry =>
										send(entry.queue === "followUp" ? { t: "promote", view, text: entry.item.text } : { t: "flush", instanceId: view.instanceId })
									}
									onEdit={entry => take(entry, true)}
									onRemove={entry => take(entry, false)}
								/>
								{writable && <PinnedCommentsRow draftKey={draftKey} onEmptied={() => editorRef.current?.focus()} />}
							</>
						}
					/>
				</ComposerEditor>
				{directCommand && !completion.popup && <ComposerNote text={directCommand} />}
				{writable && attachments.note && <ComposerNote text={attachments.note} />}
			</div>
		</div>
	);
	return <SessionQuestion view={view} requests={requests}>{page}</SessionQuestion>;
}
