import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { splitRemoteId } from "../../src/shared/machines";
import type { ModelOption } from "../../src/shared/models";
import type { Delivery, PastSession, PromptImage, RosterHost, View } from "../../src/shared/sessions";
import { movePath } from "../../src/shared/move-command";
import type { ContextAction } from "../../src/shared/session-controls";
import type { ChangedFile } from "../../src/shared/transcript";
import type { Workspace } from "../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { InputMessage } from "@/components/ui/input-message";
import { MessageScrollerProvider, useMessageScroller } from "@/components/ui/message-scroller";
import { Tooltip } from "@/components/ui/tooltip";
import { draftKey, useComposerDraft, useComposerFiles } from "../composer-drafts";
import { folderName } from "../labels";
import { useChangedFiles, useComposerData, useNextSuggestions, useNextUnverified } from "../pane-store";
import { createWorkspace, listDirectories, type ModelList } from "../reads";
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
import { useSuggestions } from "./composer-suggestions";
import type { PromptEditorHandle } from "./prompt-editor";
import { ContextRing, ContextRingMenu } from "./context-ring";
import { ConversationHeader } from "./conversation-header";
import { useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { ATTACH_ACCEPT, AttachButton, usePromptAttachments } from "./prompt-attachments";
import { DictationButton, DictationRow, useDictation } from "./composer-dictation";
import type { ModelMenuOpen } from "./model-picker";
import { ModelSlot } from "./model-slot";
import { ScheduleButton, ScheduledMessages, scheduleBlocked, useScheduleSend } from "./scheduled";
import { deliveryOf, type Subject, subjectOf } from "./subject";
import { Trajectory } from "./trajectory";
import { Transcript, type TranscriptThreads } from "./transcript";
import { UserRequestCard } from "./user-request";
import { DirectoryPicker } from "./workspace-picker";

const STEER_KEYS = shortcutKeys("steer");

/** The changed files before the server sent any, one array so the composer's menu is not rebuilt for it. */
const NO_FILES: ChangedFile[] = [];

interface ConversationProps {
	view: View;
	/** Current roster row, or `null` while no omp runs the conversation. */
	host: RosterHost | null;
	/** Last known row, for the header after its omp ended. */
	lastHost: RosterHost | null;
	/** The listed saved conversation, or `null` while omp runs it or it is not listed. */
	session: PastSession | null;
	fork: StartOf<"fork"> | null;
	onFork: (itemId: string, point: ForkPoint, draft?: string) => void;
	/** Its replies' threads; omitted where the view cannot have threads, as for a subagent. */
	threads?: TranscriptThreads;
	/** The last model list the server sent for this session; nothing while none has arrived. */
	models: ModelList;
	send: Dashboard["send"];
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
	/** The composer's placeholder while the session waits on a message, in place of "Message…". */
	placeholder?: string;
}

/**
 * One conversation or subagent: header, transcript, composer, whether omp runs it or not. A message to a conversation no omp runs wakes it.
 * Keyed by view: its draft is kept per view, in this browser, while queues and scroll reset per view.
 */
export function Conversation(props: ConversationProps) {
	return (
		<MessageScrollerProvider autoScroll>
			<LiveConversation {...props} />
		</MessageScrollerProvider>
	);
}

function placeholderOf({ writable, working, followUps, agent, phase, asleep }: Subject, idle = "Message…"): string {
	if (!writable) return asleep ? "omp cannot continue a conversation another tool wrote." : phase.phase === "live" && agent && !agent.canMessage ? "This subagent cannot be messaged." : "Messaging is unavailable for this view.";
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
	session: saved,
	fork,
	onFork,
	threads,
	models,
	send,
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
	const [draft, setDraft] = useComposerDraft(draftKey(view), "");
	const [modelsOpen, setModelsOpen] = useState<ModelMenuOpen | null>(null);
	const [directoriesOpen, setDirectoriesOpen] = useState(false);
	const [scheduleOpen, setScheduleOpen] = useState(false);
	const [contextOpen, setContextOpen] = useState(false);
	// What 1 to 9 do on the question card while they pick its options, which the empty composer answers with too.
	const answerKeys = useRef<ShortcutHandler | null>(null);
	const subject = subjectOf(view, host, lastHost, saved);
	const { shown, agent, writable, working, requests, shell, asleep } = subject;
	// The message that wakes the conversation, shown at once until omp takes it.
	const [waking, setWaking] = useState<string | null>(null);
	const attachments = usePromptAttachments(subject.images);
	useComposerFiles(writable ? draftKey(view) : null, file => attachments.onFilesChange([...attachments.files, file]));

	const session = subject.kind === "session";
	const switchable = subject.kind === "session" ? subject.switchable : null;
	const thinking = shown?.thinkingLevel ?? null;
	// Only the controls a running omp shows send it.
	const instanceId = shown?.instanceId ?? "";
	// A paired machine's session takes prompts, answers, and stops through this computer; what starts or schedules here, forks, threads, moves, dictation, and scheduled sends, stays this computer's own.
	const here = splitRemoteId(instanceId) === null;
	const { request, start } = useDashboardActions();
	// omp's `/move` refuses while a turn runs, a turn waiting on a question included.
	const movable = switchable?.status === "idle";
	const { connected } = useDashboardStatus();
	const dictation = useDictation({ composer: writable && shown && here ? { draftKey: draftKey(view), cwd: shown.cwd } : null, text: draft, editorRef, send, connected });
	const scheduleSend = useScheduleSend();
	const editPrompt = useCallback((entryId: string, text: string) => request({ t: "edit-prompt", instanceId, entryId, text }), [instanceId, request]);
	const completion = useCompletion({
		editorRef,
		draft,
		setDraft,
		completions,
		onComplete: (reqId, text, cursor) => send({ t: "complete", reqId, scope: { kind: "view", view }, text, cursor }),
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

	const prompt = (text: string, images: PromptImage[], delivery: Delivery): Promise<void> => {
		const sent = request({ t: "prompt", view, text, images, delivery });
		if (asleep) {
			setWaking(text);
			const woke = (): void => setWaking(null);
			void sent.then(woke, woke);
		}
		return sent;
	};
	const promptRef = useRef(prompt);
	promptRef.current = prompt;
	const submit = (text: string, delivery: Delivery): void => {
		completion.close();
		setDraft("");
		scrollToEnd();
		// A move the server may refuse for untrusted code goes as a move, whose refusal opens the trust dialog.
		const path = here && movable && view.agentId === null ? movePath(text) : null;
		if (path !== null) return start({ kind: "move", view, path });
		void attachments.take(text, (text, images) => prompt(text, images, delivery), () => setDraft(current => current || text));
	};
	const sendText = (text: string): void => {
		if (blockedShortcut(text, shell) === null) submit(text, deliveryOf(subject));
	};

	const directCommand = blockedShortcut(draft, shell);
	const steerable = writable && !dictation.locked && (draft.trim() !== "" || attachments.files.length > 0) && !directCommand;
	const steerDraft = (): void => submit(draft.trim(), "steer");
	const sessionId = session && shown ? view.sessionId : null;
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
	const unverified = useNextUnverified(view, working);
	// The transcript's spot under the last reply, where the list renders through a portal, so the memoized transcript does not render again for each keystroke.
	const [suggestionSlot, setSuggestionSlot] = useState<HTMLDivElement | null>(null);
	const suggestions = useSuggestions({
		prompts: writable && requests.length === 0 && !trajectory ? turnSuggestions.filter(text => blockedShortcut(text, shell) === null) : [],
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
		if (open !== null && modelsOpen === null && host) send({ t: "list-models", instanceId: host.instanceId });
		setModelsOpen(open);
	};
	const onComposerKey = useShortcuts({
		dictate: dictation.toggle,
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
			send({ t: "flush", instanceId });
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
		dictation.onKeyDown(event);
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
	// A private session leaves nothing behind, so nothing may fork it or start a thread on it; omp forks no conversation another tool wrote.
	const isPrivate = isPrivateHost(shown);
	const branches = here && !isPrivate && (!asleep || writable);
	// A conversation cut mid-turn, as by a crash, offers to carry on where it stopped.
	const interrupted = asleep && writable && saved?.interrupted === true && waking === null;
	const tail = useMemo(
		() =>
			interrupted ? (
				<p className="flex items-center gap-2 self-start text-sm text-muted-foreground">
					Interrupted
					<span aria-hidden>·</span>
					<Button variant="ghost" size="compact" onClick={() => void promptRef.current("continue", [], "steer")}>
						Continue
					</Button>
				</p>
			) : undefined,
		[interrupted],
	);

	return (
		<div className="@container/conversation flex h-full min-h-0 flex-1 flex-col">
			{header && <ConversationHeader view={view} subject={subject} session={saved} actions={actions} titleAction={titleAction} />}
			{trajectory ? (
				<Trajectory view={view} />
			) : (
				<Transcript
					view={view}
					working={working && waking === null}
					fork={fork}
					onFork={branches ? onFork : undefined}
					onEdit={switchable ? editPrompt : undefined}
					empty={empty}
					threads={branches ? threads : undefined}
					suggestionSlot={setSuggestionSlot}
					browser={here ? (host?.instanceId ?? null) : null}
					waking={waking}
					tail={tail}
				/>
			)}
			{suggestionSlot && createPortal(suggestions.list, suggestionSlot)}
			<div className="conversation-lane relative px-3 pb-3">
				{requests[0] && (
					<UserRequestCard
						key={requests[0].id}
						request={requests[0]}
						queued={requests.length - 1}
						onAnswer={answer => request({ t: "answer", instanceId, requestId: requests[0].id, answer })}
						shortcuts={focused}
						answerKeys={answerKeys}
					/>
				)}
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
						leftSlot={
							<>
								{!shown && saved && <DirectoryLabel cwd={saved.cwdDisplay} />}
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
											onPick={path => start({ kind: "move", view, path })}
											control="composer.directory"
											create={createWorkspace}
											browse={listDirectories}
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
								<DictationButton dictation={dictation} />
							</>
						)}
						placeholder={placeholderOf(subject, placeholder)}
						disabled={!writable}
						locked={dictation.locked}
						status={working ? "streaming" : "idle"}
						onStop={session ? interrupt : undefined}
						stopping={stop.pending}
						stopShortcut={shortcutLabels("interrupt")}
						sendLabel={working && subject.followUps ? "Queue a follow-up" : `${working ? "Steer" : "Send to"} ${agent ? "subagent" : "session"}`}
						beforeEditor={
							<>
								<DictationRow dictation={dictation} />
								<ScheduledMessages sessionId={scheduledId} onEdit={restoreDraft} />
								<QueuedMessages
									entries={queued}
									onSendNow={entry =>
										send(entry.queue === "followUp" ? { t: "promote", view, text: entry.item.text } : { t: "flush", instanceId })
									}
									onEdit={entry => take(entry, true)}
									onRemove={entry => take(entry, false)}
								/>
							</>
						}
					/>
				</ComposerEditor>
				{directCommand && !completion.popup && <ComposerNote text={directCommand} />}
				{writable && attachments.note && <ComposerNote text={attachments.note} />}
			</div>
		</div>
	);
}
