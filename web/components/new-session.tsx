import { IconCrossMedium, IconFlag1, IconImac, IconLock, IconSparklesTwo, IconUnlocked } from "central-icons";
import { BackdropSelect, NewSessionBackdrop } from "@/components/new-session-backdrop";
import { type KeyboardEvent, useContext, useEffect, useRef, useState } from "react";
import type { BranchChoice } from "../../src/shared/git";
import type { MachineView } from "../../src/shared/machines";
import { type NewSessionRequest, newSessionRequest, type RosterHost } from "../../src/shared/sessions";
import type { Workspace } from "../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { InputMessage } from "@/components/ui/input-message";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { clearDraft, NEW_DRAFT_KEY, useComposerDraft } from "../composer-drafts";
import { runningDuplicate } from "../duplicate-session";
import { folderName, hostLabel, PRIVATE_NOTE } from "../labels";
import type { Completions } from "../pane-store";
import { usePinnedSkill } from "../pinned-skill";
import { draftPlace, machineChoices } from "../new-session-place";
import { machinesStore } from "../reads";
import { useDraftModelSelection } from "../use-draft-model";
import { useShortcuts } from "../shortcuts";
import type { ScheduleWhen } from "../scheduled-model";
import type { FailedStart, NewOp } from "../starts";
import type { NewSessionTarget } from "../use-dashboard";
import { useGitCheckout } from "../use-git-checkout";
import { useAction } from "../use-action";
import { useSkills } from "../use-skills";
import { AppMark } from "./app-mark";
import { CommandPicker } from "./command-picker";
import { useCompletion } from "./completion-popup";
import { blockedShortcut, ComposerEditor, ComposerNote, EmptyConversation } from "./composer";
import { BranchPicker, targetOf } from "./git";
import { ATTACH_ACCEPT, AttachButton, usePromptAttachments } from "./prompt-attachments";
import { DictationButton, DictationRow, useDictation } from "./composer-dictation";
import { MentionListsContext, OpenProjectsContext, useDashboardActions } from "./dashboard-context";
import { ERROR_TEXT, FormDialog, FormDialogHeader } from "./form-dialog";
import { PrivateFacts } from "./new-session-modes";
import type { PromptEditorHandle } from "./prompt-editor";
import { ModelPicker } from "./model-picker";
import { Header } from "./page-header";
import { ScheduleButton, scheduleBlocked, type ScheduleTrigger, useScheduleSend } from "./scheduled";
import { DirectoryPicker } from "./workspace-picker";

interface NewSessionProps {
	/** Where omp starts, as typed or displayed (`~/code/webapp`). */
	cwd: string;
	/** The workspaces, as {@link listWorkspaces} lists them, which the directory picker offers. */
	workspaces: Workspace[];
	/** The start of this draft that failed: its reason shows, and the draft opens on its images, machine, branch, model, skill and privacy. */
	failed: FailedStart<"new"> | null;
	connected: boolean;
	/** The server's last answer to this draft's `complete`. */
	completions: Completions | null;
	/** Ask for `/`, `$`, and `@` suggestions, resolved as a session started in `cwd` would resolve them. */
	onComplete: (reqId: number, text: string, cursor: number) => void;
	/** Move the draft to directory `cwd`, as typed or displayed. */
	onPickCwd: (cwd: string) => void;
	/**
	 * Start omp with the first message: in `cwd`, or on `branch` when it names one; on `model`, else on omp's default; at
	 * `thinking` when it names a level; through `skill` when it names one. `on` is the paired machine picked and the
	 * directory there, one of its own paths; `null` starts on this computer.
	 */
	onStart: (op: StartFields, on: { machine: string; cwd: string } | null) => void | Promise<void>;
	/** Start the same session at `when` instead, with no page open; resolves once the server saved it. */
	onSchedule?: (op: ScheduledOp, when: ScheduleWhen) => Promise<void>;
	/** The project the session joins once it starts; `null` for none. */
	projectId: string | null;
	/** Start the session in no project instead. */
	onDropProject?: () => void;
	/** A scheduled start opened to edit: the draft starts as it, sending saves it, **Start now** calls `onStart`, and `onSchedule` moves its time. */
	scheduled?: ScheduledDraft;
	/** Where this browser keeps the unsent text; `null` keeps none. */
	draftKey: string | null;
	/** Close the New session dialog the draft shows in, which keeps its text; a scheduled start shows on its own page instead. */
	onClose?: () => void;
	/** The paired machine the draft opens on, in its first directory there, until another place is picked; `null` or omitted for this computer. */
	machine?: string | null;
}

/** What a start takes from the draft: everything but where it runs and the project it joins. */
type StartFields = Omit<NewOp, "kind" | "cwd" | "projectId" | "stepIds" | "machine">;

/** What a scheduled start keeps of the draft: text only, in the draft's directory. */
export type ScheduledOp = Omit<StartFields, "images">;

export interface ScheduledDraft {
	request: NewSessionRequest;
	/** When it starts, as its sidebar row says it. */
	when: string;
	/** Why its last attempt failed, `null` unless it did. */
	error: string | null;
	/** It is sending, or an edit of it waits on the server. */
	busy: boolean;
	/** Save the draft over it, keeping its time. */
	onSave: (op: ScheduledOp) => Promise<void>;
	/** Cancel it, or dismiss it once it failed. */
	onCancel: () => void;
}

/**
 * The New session dialog's draft for `target`: Esc, a click outside, or its close button closes it and keeps the text,
 * and a start or a send later closes it too. A start closes it as it is sent, never waiting for omp to start.
 */
export function NewSessionDialog({ target, defaultWorkspace, workspaces, failed, connected, completions }: {
	target: NewSessionTarget;
	/** Where the session starts while `target` names no directory. */
	defaultWorkspace: string;
	workspaces: Workspace[];
	failed: FailedStart<"new"> | null;
	connected: boolean;
	completions: Completions | null;
}) {
	const { send, start, openNewSession, closeNewSession } = useDashboardActions();
	const scheduleSend = useScheduleSend();
	const cwd = target.cwd ?? defaultWorkspace;
	const { projectId, stepIds } = target;
	return (
		<NewSession
			cwd={cwd}
			workspaces={workspaces}
			failed={failed}
			connected={connected}
			completions={completions}
			onComplete={(reqId, text, cursor) => send({ t: "complete", reqId, scope: { kind: "new", cwd }, text, cursor })}
			// A failed start's error is about the directory left behind, which opening the draft again forgets.
			onPickCwd={next => openNewSession({ ...target, cwd: next })}
			machine={target.machine}
			// The start carries the text, which a failure puts back in the draft as the dialog opens again.
			onStart={(op, on) => {
				start({ kind: "new", cwd: on?.cwd ?? cwd, machine: on?.machine ?? null, ...op, projectId, stepIds });
				clearDraft(NEW_DRAFT_KEY);
				closeNewSession();
			}}
			onSchedule={async (op, when) => {
				await scheduleSend({ kind: "start", request: newSessionRequest(cwd, op.prompt, { ...op, projectId, stepIds }) }, when);
				clearDraft(NEW_DRAFT_KEY);
				closeNewSession();
			}}
			projectId={projectId}
			onDropProject={() => openNewSession({ cwd: target.cwd })}
			draftKey={NEW_DRAFT_KEY}
			onClose={closeNewSession}
		/>
	);
}

/**
 * A session not started yet, with the same composer a live session has. omp starts in `cwd` only when the first message
 * is sent, so leaving the draft leaves nothing running. The New session dialog closes as it sends; a start that fails opens
 * it again on the message, its images, and its picks.
 * The composer picks the directory, the model, and in a git checkout the branch; another branch than `cwd`'s runs in its own worktree.
 * A skill pinned in the settings shows as a toggle, on until you turn it off for this session.
 * The plain draft shows in the New session dialog; a scheduled start's shows as its page.
 */
export function NewSession({ cwd, workspaces, failed, connected, completions, onComplete, onPickCwd, onStart, onSchedule, projectId, onDropProject, scheduled, draftKey, onClose, machine = null }: NewSessionProps) {
	const initial = scheduled?.request ?? failed?.op ?? null;
	const editorRef = useRef<PromptEditorHandle>(null);
	const pickFiles = useRef<(accept?: string) => void>(null);
	// A failed start's text is back in the kept draft already, so closing the dialog again keeps it.
	const [draft, setDraft] = useComposerDraft(draftKey, scheduled?.request.prompt ?? "");
	const attachments = usePromptAttachments(true);
	useEffect(() => attachments.restore(failed?.op.images ?? []), []);
	const [picked, setPicked] = useState<{ cwd: string; choice: BranchChoice | null } | null>(initial && { cwd: initial.cwd, choice: initial.branch });
	// Only the New session dialog's own draft outside a project starts on a paired machine: a scheduled start runs here, and a project's steps are this computer's.
	const choosesMachine = !scheduled && projectId === null;
	const machines = machinesStore.usePolling(null, choosesMachine).read?.data ?? null;
	const [there, setThere] = useState<{ machine: string; cwd: string | null } | null>(failed?.op.machine ? { machine: failed.op.machine, cwd: failed.op.cwd } : machine === null ? null : { machine, cwd: null });
	const thereMachine = there !== null && choosesMachine ? machines?.find(each => each.id === there.machine) : undefined;
	// A machine removed from Settings, or a list that empties, puts the draft back on this computer.
	if (there !== null && machines !== null && !thereMachine) setThere(null);
	const place = draftPlace({ cwd, workspaces }, there && thereMachine ? { machine: thereMachine, cwd: there.cwd } : null);
	const machineId = place.machine?.id ?? null;
	const models = useDraftModelSelection(place.cwd, initial ?? undefined, machineId);
	const [pinnedSkill] = usePinnedSkill();
	// A scheduled start keeps the skill it was saved with; with its skill turned off, the toggle offers the pinned one.
	const draftSkill = initial?.skill ?? pinnedSkill;
	const [skipSkill, setSkipSkill] = useState(initial !== null && initial.skill === null);
	const [privateOn, setPrivate] = useState(initial?.private ?? false);
	// A draft for a project is never private, since nothing may link to a private session.
	const linked = projectId !== null;
	const isPrivate = !linked && privateOn;
	// Until the open projects arrive, or for one no longer open, the draft still names its project, so it can be dropped.
	const openProjects = useContext(OpenProjectsContext);
	const project = projectId === null ? null : (openProjects.find(each => each.id === projectId)?.name ?? "Project");
	const skills = useSkills(cwd);
	// The server decides whether the skill applies; the toggle only shows what it will decide.
	const listedSkills = skills.error === null ? skills.data?.skills : [];
	const skillState: SkillState = listedSkills && !listedSkills.some(skill => skill.name === draftSkill) ? "missing" : skipSkill ? "off" : "on";
	// A message that opens with `/` runs its own skill or command and skips the pinned one, so the toggle has nothing to say.
	const ownCommand = draft.trimStart().startsWith("/");
	const [directoriesOpen, setDirectoriesOpen] = useState(false);
	const [scheduleOpen, setScheduleOpen] = useState(false);
	// A failed start can still have added the branch and its worktree, so the picker reads the checkout again.
	const checkout = useGitCheckout(place.branches ? cwd : null, failed);
	const pickedChoice = place.branches && picked?.cwd === cwd ? picked.choice : null;
	// A new branch that a failed start created is an existing one now, so the next start uses it as such.
	const choice: BranchChoice | null =
		pickedChoice?.kind === "new" && checkout?.branches.some(branch => branch.name === pickedChoice.name)
			? { kind: "existing", name: pickedChoice.name }
			: pickedChoice;
	const starting = scheduled?.busy ?? false;
	const typeable = connected && !starting;
	// Choosing the draft's directory, from the composer's picker or a sidebar's new session, hands it the keyboard.
	useEffect(() => {
		if (typeable) editorRef.current?.focus();
	}, [cwd]);
	// Once it can be typed in, it takes the keyboard only if nothing else holds it, so a reconnect never pulls the caret out of another field.
	useEffect(() => {
		if (typeable && document.activeElement === document.body) editorRef.current?.focus();
	}, [typeable]);
	const privacy = linked ? null : <PrivatePill on={isPrivate} onToggle={() => setPrivate(on => !on)} disabled={starting} />;
	const projectPill = project === null || !onDropProject ? null : <ProjectPill name={project} onDrop={onDropProject} disabled={starting} />;
	const completion = useCompletion({ editorRef, draft, setDraft, completions, onComplete, composer: { sessionId: null, changed: [], categories: null } });
	const { send } = useDashboardActions();
	// A composer that keeps no draft, as a scheduled start's, has nowhere to put text that lands after it closes.
	const dictation = useDictation({ composer: draftKey !== null && !starting && place.dictates ? { draftKey, cwd } : null, text: draft, editorRef, send, connected });
	const onComposerKey = useShortcuts({
		dictate: dictation.toggle,
		attachFiles: () => {
			if (starting || scheduled || !pickFiles.current) return false;
			pickFiles.current();
		},
		model: () => {
			if (starting || !connected) return false;
			models.openModels("models");
		},
		directory: () => {
			if (starting) return false;
			setDirectoriesOpen(open => !open);
		},
		thinking: () => {
			if (starting || !connected || !models.levels?.length) return false;
			models.pickThinking(models.levels[(models.levels.indexOf(models.thinking ?? "") + 1) % models.levels.length]);
		},
		sendLater: () => {
			if (starting || !connected || !onSchedule || !place.schedulable || scheduleBlocked(draft, attachments.files.length) !== null) return false;
			setScheduleOpen(true);
		},
		// Only the New session dialog's own draft: a scheduled start or a project's draft keeps its privacy.
		privateSession: () => {
			if (scheduled || linked || starting) return false;
			setPrivate(true);
		},
		focusComposer: () => {
			const editor = editorRef.current;
			if (!editor?.editable()) return false;
			editor.focus();
		},
	});
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
		if (completion.onMenuKeyDown(event)) return;
		dictation.onKeyDown(event);
		onComposerKey(event);
		// On the scheduled page Esc leaves the text box; in the dialog it closes the dialog.
		if (scheduled && !event.defaultPrevented && event.key === "Escape") {
			event.currentTarget.blur();
			event.preventDefault();
		}
	};
	const directCommand = blockedShortcut(draft, "new");
	// A start whose prompt a running session of this workspace already has as its title waits for Open it or Start anyway.
	const hosts = useContext(MentionListsContext)?.hosts;
	const { open } = useDashboardActions();
	const [twin, setTwin] = useState<{ text: string; host: RosterHost } | null>(null);
	if (twin !== null && twin.text.trim() !== draft.trim()) setTwin(null);
	const opOf = (prompt: string): ScheduledOp => ({ prompt, branch: choice, model: models.model, thinking: models.thinking, skill: skipSkill || !place.skill ? null : draftSkill, private: isPrivate });
	const start = useAction(async (op: StartFields) => onStart(op, machineId !== null && place.cwd !== null ? { machine: machineId, cwd: place.cwd } : null), "Could not start the session");
	const schedule = useAction(async (when: ScheduleWhen) => {
		const prompt = draft.trim();
		await onSchedule?.(opOf(prompt), when);
		if (!scheduled) setDraft(current => (current.trim() === prompt ? "" : current));
	}, "Could not schedule the session");
	const save = useAction(async (prompt: string) => scheduled?.onSave(opOf(prompt)), "Could not save the scheduled session");
	const target = checkout ? targetOf(checkout, cwd, choice) : { dir: place.cwd ?? "", creates: false };
	const name = place.cwd === null ? null : (folderName(target.dir) ?? target.dir);
	const error = scheduled ? scheduled.error : (failed?.error ?? null);
	// A private draft lists what ending it deletes and what stays under the composer.
	const panel = scheduled || !isPrivate ? null : <PrivateFacts />;
	const pickers = (
		<>
			{choosesMachine && machines !== null && machines.length > 0 && <MachinePicker machines={machines} current={place.machine} disabled={starting} onPick={next => setThere(next === null ? null : { machine: next, cwd: null })} />}
			<DirectoryPicker
				cwd={place.cwd}
				workspaces={place.workspaces}
				creates={place.creates}
				disabled={starting}
				shortcut="directory"
				open={directoriesOpen}
				onOpenChange={setDirectoriesOpen}
				onPick={next => (machineId !== null ? setThere({ machine: machineId, cwd: next }) : onPickCwd(next))}
				control="composer.directory"
			/>
			{scheduled && checkout && <BranchPicker checkout={checkout} choice={choice} onChoose={next => setPicked({ cwd, choice: next })} disabled={starting} />}
		</>
	);
	// The New session dialog's draft, which a scheduled start's is not.
	const plain = !scheduled;
	const sendLater = (trigger: ScheduleTrigger) => <ScheduleButton trigger={trigger} draft={draft} files={attachments.files.length} disabled={starting || !connected} pending={schedule.pending} onSchedule={schedule.run} open={scheduleOpen} onOpenChange={setScheduleOpen} />;
	const composerBox = useRef<HTMLDivElement>(null);
	const composer = (
		<ComposerEditor value={editorRef}>
			<div ref={composerBox} className={cn("mx-auto w-full max-w-conversation px-3 pb-3", plain && "pt-3")}>
				<div className="relative">
					{completion.popup}
					<InputMessage
						className={cn(isPrivate && "outline-2 outline-foreground")}
						minRows={plain ? 4 : undefined}
						maxRows={plain ? 16 : undefined}
						editorRef={editorRef}
						filePickerRef={pickFiles}
						value={draft}
						onValueChange={completion.onValueChange}
						onSend={text => {
							if (directCommand || place.note) return;
							completion.close();
							if (scheduled) save.run(text.trim());
							else {
								const host = hosts && place.cwd !== null && machineId === null ? runningDuplicate(text, place.cwd, hosts) : null;
								if (host !== null && twin?.text !== text) return setTwin({ text, host });
								setTwin(null);
								void attachments.read(text, (prompt, images) => start.run({ ...opOf(prompt), images }));
							}
						}}
						placeholder={scheduled ? "Message this session…" : "Describe the work and how you'll know it's done: a test, a screenshot, a number"}
						files={attachments.files}
						onFilesChange={attachments.onFilesChange}
						accept={ATTACH_ACCEPT}
						leftSlot={
							<>
								{pickers}
								<ModelPicker {...models.picker} disabled={starting || !connected} control="composer.model" />
								{draftSkill !== null && !ownCommand && place.skill && <SkillToggle name={draftSkill} state={skillState} onToggle={() => setSkipSkill(skip => !skip)} disabled={starting} />}
							</>
						}
						rightSlot={({ openFilePicker }) => (
							<>
								{/* A scheduled start's clock moves its time, as its empty state says. */}
								{scheduled && sendLater("clock")}
								{!scheduled && <AttachButton onClick={() => openFilePicker()} disabled={starting} />}
								{place.dictates && <DictationButton dictation={dictation} />}
								{/* Scheduling is a second way to send, so it sits beside Send as its menu rather than among the tools; a scheduled start runs on this computer. */}
								{plain && place.schedulable && sendLater("chevron")}
							</>
						)}
						disabled={starting || !connected}
						locked={dictation.locked}
						beforeEditor={<DictationRow dictation={dictation} />}
						sendLabel={scheduled ? "Save" : "Start session"}
						sending={starting || save.pending}
						editorProps={{
							...completion.editorProps,
							onKeyDown,
							onPaste: scheduled ? undefined : attachments.onPaste,
						}}
					/>
				</div>
				{twin !== null && (
					<p role="alert" className="mt-2 flex flex-wrap items-center gap-2 px-1 text-sm">
						<span className="min-w-0 [overflow-wrap:anywhere]">Already running: {hostLabel(twin.host)}</span>
						<Button
							variant="secondary"
							size="compact"
							className="shrink-0"
							onClick={() => {
								open({ kind: "live", instanceId: twin.host.instanceId, agentId: null }, "replace");
								onClose?.();
							}}
						>
							Open it
						</Button>
						<Button variant="ghost" size="compact" className="shrink-0" onClick={() => void attachments.read(twin.text, (prompt, images) => start.run({ ...opOf(prompt), images }))}>
							Start anyway
						</Button>
					</p>
				)}
				{directCommand && !completion.popup && <ComposerNote text={directCommand} />}
				{place.note && <ComposerNote text={place.note} />}
				{attachments.note && <ComposerNote text={attachments.note} />}
				{panel}
			</div>
		</ComposerEditor>
	);
	if (!scheduled) {
		return (
			<FormDialog
				busy={false}
				onClose={() => onClose?.()}
				// Tall enough that the scene shows under the welcome; the composer keeps the conversation's width.
				className="top-[10vh] h-[min(80vh,calc(100vh-2rem))] w-[min(64rem,calc(100vw-2rem))] overflow-hidden"
				initialFocus={() => composerBox.current?.querySelector<HTMLElement>("[contenteditable='true']") ?? null}
			>
				<FormDialogHeader
					title="New session"
					busy={false}
					actions={
						<div className="mr-1 flex items-center gap-1.5">
							<BackdropSelect className="rounded-full border-0 bg-transparent pl-3 text-xs font-medium text-muted-foreground ring-1 ring-border ring-inset hover:bg-hover hover:text-foreground" />
							{projectPill}
							{privacy}
						</div>
					}
				/>
				{error !== null && (
					<p role="alert" className={cn(ERROR_TEXT, "px-4 pt-2")}>
						{error}
					</p>
				)}
				{/* The welcome and the composer sit together in the middle. When a long draft leaves no room, the welcome hides whole rather than cut mid-line, then the body scrolls, so the header and the composer's buttons stay in view. */}
				<div className="relative isolate flex min-h-0 flex-1 flex-col">
					<NewSessionBackdrop />
					<div className="flex min-h-0 flex-1 flex-col overflow-y-auto py-6">
						{/* A column that wraps: the empty first item holds the first column, so a welcome taller than the room left wraps into a second column, which the clip hides. */}
						<div className="mt-auto flex min-h-0 flex-col flex-wrap overflow-hidden">
							<div className="w-full" />
							<NewSessionWelcome folder={name} machine={place.machine?.name ?? null} isPrivate={isPrivate} />
						</div>
						{/* The pickers sit inside the composer, so a pick hands the focus back to its text box. */}
						<div className="mb-auto shrink-0">{composer}</div>
					</div>
				</div>
			</FormDialog>
		);
	}
	return (
		<div className="relative isolate flex h-full min-h-0 flex-1 flex-col">
			<Header title="Scheduled session" meta={scheduled.when}>
				{projectPill}
				{privacy}
				<Button variant="ghost" size="compact" disabled={starting || !connected || !draft.trim() || directCommand !== null} onClick={() => start.run({ ...opOf(draft.trim()), images: [] })}>
					{scheduled.error ? "Try again now" : "Start now"}
				</Button>
				<Button variant="ghost" size="compact" disabled={starting || !connected} onClick={scheduled.onCancel}>
					{scheduled.error ? "Dismiss" : "Cancel"}
				</Button>
			</Header>
			{error !== null && (
				<p role="alert" className="border-b border-border px-6 py-2 text-xs text-destructive">
					Not sent: {error}
				</p>
			)}
			<EmptyConversation title={`Scheduled in ${name ?? cwd}`}>
				It starts at its time as Start session would start it. Edit the message, model, skill, directory, or branch, then save; the clock moves its time.
			</EmptyConversation>
			{/* The composer docks at the page's bottom; only a scheduled start shows the branch. The pickers sit inside the composer, so a pick hands the focus back to its text box. */}
			{composer}
		</div>
	);
}

/** The composer's machine chip, left of the directory: **This computer**, then every paired machine, those not online shown with why and not pickable. */
function MachinePicker({ machines, current, disabled, onPick }: { machines: MachineView[]; current: { id: string; name: string } | null; disabled: boolean; onPick: (machine: string | null) => void }) {
	const label = current?.name ?? "This computer";
	return (
		<CommandPicker
			trigger={label}
			icon={IconImac}
			ariaLabel={`Machine: ${label}`}
			tooltip="The computer the session runs on"
			disabled={disabled}
			className="min-w-0"
			width="md"
			side="top"
			list={{
				kind: "ready",
				groups: [
					{
						key: "machines",
						items: [
							{ value: "This computer", label: "This computer", selected: current === null, onSelect: () => onPick(null) },
							...machineChoices(machines).map(({ id, name, reason }) => ({
								value: `machine ${id}`,
								keywords: [name],
								label: <span className="truncate">{reason ?? name}</span>,
								ariaLabel: reason ?? name,
								selected: current?.id === id,
								disabled: reason !== null,
								onSelect: () => onPick(id),
							})),
						],
					},
				],
			}}
		/>
	);
}

/** Whether the pinned skill applies: `missing` when the directory has no such skill. */
type SkillState = "on" | "off" | "missing";

function skillTitle(name: string, state: SkillState): string {
	switch (state) {
		case "on":
			return `The first message goes through /skill:${name}. Click to start without it.`;
		case "off":
			return `Click to send the first message through /skill:${name}.`;
		case "missing":
			return `No skill named ${name} in this directory, so the session starts without it.`;
		default: {
			const unhandled: never = state;
			return unhandled;
		}
	}
}

function SkillToggle({ name, state, onToggle, disabled }: { name: string; state: SkillState; onToggle: () => void; disabled: boolean }) {
	// A missing skill is still explained: the tooltip says why the chip does nothing.
	const off = disabled || state === "missing";
	return (
		<Tooltip content={skillTitle(name, state)} disabled={off} delayDuration={QUICK_TOOLTIP_DELAY}>
			<Button
				variant="ghost"
				size="compact"
				leadingIcon={IconSparklesTwo}
				aria-pressed={state === "on"}
				aria-label={`Skill ${name}`}
				onClick={onToggle}
				disabled={off}
				// On a phone, where the composer's row runs short, the skill's name truncates first, its ellipsis styled with it, but stays a tappable chip.
				className="max-phone:max-w-28 max-phone:min-w-16"
			>
				<span className={cn("max-phone:block max-phone:truncate", state !== "on" && "text-muted-foreground line-through")}>{name}</span>
			</Button>
		</Tooltip>
	);
}

const HEADER_PILL =
	"inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium ring-1 ring-border ring-inset transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-none disabled:opacity-50";

/** The header's Private switch: an outlined pill while off, a filled one with a close mark while on. */
function PrivatePill({ on, onToggle, disabled }: { on: boolean; onToggle: () => void; disabled: boolean }) {
	return (
		<Tooltip content={PRIVATE_NOTE} disabled={disabled}>
			<button
				type="button"
				aria-pressed={on}
				onClick={onToggle}
				disabled={disabled}
				className={cn(HEADER_PILL, on ? "bg-foreground text-background ring-foreground" : "text-muted-foreground hover:bg-hover hover:text-foreground")}
			>
				{on ? <IconLock className="size-3.5" /> : <IconUnlocked className="size-3.5" />}
				Private
				{on && <IconCrossMedium className="size-3" />}
			</button>
		</Tooltip>
	);
}

/** The header's project the draft starts in, with a close mark that starts it in none. */
function ProjectPill({ name, onDrop, disabled }: { name: string; onDrop: () => void; disabled: boolean }) {
	const label = `Start the session in no project instead of ${name}`;
	return (
		<Tooltip content={label} disabled={disabled}>
			<button type="button" aria-label={label} onClick={onDrop} disabled={disabled} className={cn(HEADER_PILL, "max-w-64 text-foreground hover:bg-hover")}>
				<IconFlag1 className="size-3.5 shrink-0" />
				<span className="truncate">{name}</span>
				<IconCrossMedium className="size-3 shrink-0 text-muted-foreground" />
			</button>
		</Tooltip>
	);
}

/** What the New session dialog says above its composer: the omp mark, or a lock for a private draft, then a serif question naming where the work happens, the paired machine included; before a machine's draft has a directory, it asks for one. */
function NewSessionWelcome({ folder, machine, isPrivate }: { folder: string | null; machine: string | null; isPrivate: boolean }) {
	return (
		<div className="mx-auto flex w-full max-w-conversation flex-col items-center px-6 pb-6 text-center">
			{isPrivate ? <IconLock aria-hidden="true" className="size-7" /> : <AppMark className="size-8" />}
			<h2 className="mt-5 max-w-lg font-serif text-[2rem] leading-tight font-normal tracking-tight text-balance">
				{folder === null ? (
					`Pick a directory on ${machine ?? "this computer"}`
				) : (
					<>
						What should we work on in <span className="underline decoration-primary/40 decoration-2 underline-offset-[6px]">{folder}</span>
						{machine !== null && ` on ${machine}`}?
					</>
				)}
			</h2>
		</div>
	);
}
