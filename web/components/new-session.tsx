import { IconCrossMedium, IconFlag1, IconLock, IconSparklesTwo, IconUnlocked } from "central-icons";
import { type KeyboardEvent, useContext, useEffect, useRef, useState } from "react";
import { NewSessionBackdrop } from "@/components/new-session-backdrop";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { BranchChoice } from "../../src/shared/git";
import type { MachineView } from "../../src/shared/machines";
import type { NewSessionRequest } from "../../src/shared/sessions";
import type { Workspace } from "../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { InputMessage } from "@/components/ui/input-message";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { useComposerDraft } from "../composer-drafts";
import { folderName, PRIVATE_NOTE } from "../labels";
import type { Completions } from "../pane-store";
import { usePinnedSkill } from "../pinned-skill";
import { machinesStore } from "../reads";
import { useDraftModelSelection } from "../use-draft-model";
import { useShortcuts } from "../shortcuts";
import type { ScheduleWhen } from "../scheduled-model";
import type { NewOp, StartOf } from "../starts";
import { useGitCheckout } from "../use-git-checkout";
import { useAction } from "../use-action";
import { useSkills } from "../use-skills";
import { AppMark } from "./app-mark";
import { useCompletion } from "./completion-popup";
import { blockedShortcut, ComposerEditor, ComposerNote, EmptyConversation } from "./composer";
import { BranchPicker, targetOf } from "./git";
import { ATTACH_ACCEPT, AttachButton, usePromptAttachments } from "./prompt-attachments";
import { DictationButton, DictationRow, useDictation } from "./composer-dictation";
import { OpenProjectsContext, useDashboardActions } from "./dashboard-context";
import { PrivateFacts } from "./new-session-modes";
import type { PromptEditorHandle } from "./prompt-editor";
import { ModelPicker } from "./model-picker";
import { Header } from "./page-header";
import { ScheduleButton, scheduleBlocked, type ScheduleTrigger } from "./scheduled";
import { DirectoryPicker } from "./workspace-picker";

interface NewSessionProps {
	/** Where omp starts, as typed or displayed (`~/code/webapp`). */
	cwd: string;
	/** The workspaces, as {@link listWorkspaces} lists them, which the directory picker offers. */
	workspaces: Workspace[];
	launch: StartOf<"new"> | null;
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
 * A session not started yet, with the same composer a live session has. omp starts in `cwd` only when the first message
 * is sent, so leaving the draft leaves nothing running. The message and its images stay in the composer until the session opens.
 * The composer picks the directory, the model, and in a git checkout the branch; another branch than `cwd`'s runs in its own worktree.
 * A skill pinned in the settings shows as a toggle, on until you turn it off for this session.
 */
export function NewSession({ cwd, workspaces, launch, connected, completions, onComplete, onPickCwd, onStart, onSchedule, projectId, onDropProject, scheduled, draftKey }: NewSessionProps) {
	const initial = scheduled?.request ?? null;
	const editorRef = useRef<PromptEditorHandle>(null);
	const pickFiles = useRef<(accept?: string) => void>(null);
	const [draft, setDraft] = useComposerDraft(draftKey, initial?.prompt ?? "");
	const attachments = usePromptAttachments(true);
	const [picked, setPicked] = useState<{ cwd: string; choice: BranchChoice | null } | null>(initial && { cwd: initial.cwd, choice: initial.branch });
	// Only the new-session page's own draft outside a project starts on a paired machine: a scheduled start runs here, and a project's steps are this computer's.
	const choosesMachine = !scheduled && projectId === null;
	const machines = machinesStore.usePolling(null, choosesMachine).read?.data ?? [];
	const [remote, setRemote] = useState<{ machine: string; cwd: string | null } | null>(null);
	const onMachine = choosesMachine ? remote : null;
	const machine = onMachine && (machines.find(each => each.id === onMachine.machine) ?? null);
	// The machine's own directory: its first workspace until one is picked.
	const remoteCwd = onMachine && (onMachine.cwd ?? machine?.workspaces[0]?.cwdDisplay ?? null);
	const draftCwd = onMachine ? (remoteCwd ?? "") : cwd;
	const machineNote = onMachine === null ? null : !machine ? "That machine is not in Settings › Machines any more." : (unavailable(machine)?.note ?? (remoteCwd === null ? `Pick a directory on ${machine.name}.` : null));
	const models = useDraftModelSelection(draftCwd, initial ?? undefined, onMachine?.machine ?? null);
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
	const checkout = useGitCheckout(onMachine ? null : cwd, launch?.phase === "failed" ? launch : null);
	const pickedChoice = picked?.cwd === cwd ? picked.choice : null;
	// A new branch that a failed start created is an existing one now, so the next start uses it as such.
	const choice: BranchChoice | null =
		pickedChoice?.kind === "new" && checkout?.branches.some(branch => branch.name === pickedChoice.name)
			? { kind: "existing", name: pickedChoice.name }
			: pickedChoice;
	const starting = launch?.phase === "starting" || (scheduled?.busy ?? false);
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
	const dictation = useDictation({ composer: draftKey !== null && !starting ? { draftKey, cwd } : null, text: draft, editorRef, send, connected });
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
			if (starting || !connected || !onSchedule || onMachine || scheduleBlocked(draft, attachments.files.length) !== null) return false;
			setScheduleOpen(true);
		},
		// Only the new-session page's own draft: a scheduled start or a project's draft keeps its privacy.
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
		if (!event.defaultPrevented && event.key === "Escape") {
			event.currentTarget.blur();
			event.preventDefault();
		}
	};
	const directCommand = blockedShortcut(draft, "new");
	const opOf = (prompt: string): ScheduledOp => ({ prompt, branch: choice, model: models.model, thinking: models.thinking, skill: skipSkill || onMachine ? null : draftSkill, private: isPrivate });
	const start = useAction(async (op: StartFields) => onStart(op, onMachine && remoteCwd !== null ? { machine: onMachine.machine, cwd: remoteCwd } : null), "Could not start the session");
	const schedule = useAction(async (when: ScheduleWhen) => {
		const prompt = draft.trim();
		await onSchedule?.(opOf(prompt), when);
		if (!scheduled) setDraft(current => (current.trim() === prompt ? "" : current));
	}, "Could not schedule the session");
	const save = useAction(async (prompt: string) => scheduled?.onSave(opOf(prompt)), "Could not save the scheduled session");
	const target = checkout ? targetOf(checkout, cwd, choice) : { dir: draftCwd, creates: false };
	const name = folderName(target.dir) ?? target.dir;
	const error = scheduled ? scheduled.error : launch?.phase === "failed" ? launch.error : null;
	// A private draft lists what ending it deletes and what stays under the composer.
	const panel = scheduled || !isPrivate ? null : <PrivateFacts />;
	const pickers = (
		<>
			<DirectoryPicker
				cwd={draftCwd}
				workspaces={onMachine ? (machine?.workspaces ?? []) : workspaces}
				creates={!onMachine}
				disabled={starting}
				shortcut="directory"
				open={directoriesOpen}
				onOpenChange={setDirectoriesOpen}
				onPick={next => (onMachine ? setRemote({ machine: onMachine.machine, cwd: next }) : onPickCwd(next))}
				control="composer.directory"
			/>
			{scheduled && checkout && <BranchPicker checkout={checkout} choice={choice} onChoose={next => setPicked({ cwd, choice: next })} disabled={starting} />}
		</>
	);
	// The new-session page itself, which a scheduled start's draft is not.
	const plain = !scheduled;
	const sendLater = (trigger: ScheduleTrigger) => <ScheduleButton trigger={trigger} draft={draft} files={attachments.files.length} disabled={starting || !connected} pending={schedule.pending} onSchedule={schedule.run} open={scheduleOpen} onOpenChange={setScheduleOpen} />;
	const composer = (
		<ComposerEditor value={editorRef}>
			<div className="mx-auto w-full max-w-conversation px-3 pb-3">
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
							if (directCommand || machineNote) return;
							completion.close();
							if (scheduled) save.run(text.trim());
							else void attachments.read(text, (prompt, images) => start.run({ ...opOf(prompt), images }));
						}}
						placeholder={scheduled ? "Message this session…" : "Describe the work and how you'll know it's done: a test, a screenshot, a number"}
						files={attachments.files}
						onFilesChange={attachments.onFilesChange}
						accept={ATTACH_ACCEPT}
						leftSlot={
							<>
								{pickers}
								<ModelPicker {...models.picker} disabled={starting || !connected} control="composer.model" />
								{draftSkill !== null && !ownCommand && !onMachine && <SkillToggle name={draftSkill} state={skillState} onToggle={() => setSkipSkill(skip => !skip)} disabled={starting} />}
							</>
						}
						rightSlot={({ openFilePicker }) => (
							<>
								{/* A scheduled start's clock moves its time, as its empty state says. */}
								{scheduled && sendLater("clock")}
								{!scheduled && <AttachButton onClick={() => openFilePicker()} disabled={starting} />}
								<DictationButton dictation={dictation} />
								{/* Scheduling is a second way to send, so it sits beside Send as its menu rather than among the tools; a scheduled start runs on this computer. */}
								{plain && !onMachine && sendLater("chevron")}
							</>
						)}
						disabled={starting || !connected}
						locked={dictation.locked}
						beforeEditor={<DictationRow dictation={dictation} />}
						sendLabel={scheduled ? "Save" : starting ? "Starting session" : "Start session"}
						sending={starting || save.pending}
						editorProps={{
							...completion.editorProps,
							onKeyDown,
							onPaste: scheduled ? undefined : attachments.onPaste,
						}}
					/>
				</div>
				{directCommand && !completion.popup && <ComposerNote text={directCommand} />}
				{machineNote && <ComposerNote text={machineNote} />}
				{attachments.note && <ComposerNote text={attachments.note} />}
				{panel}
			</div>
		</ComposerEditor>
	);
	return (
		<div className="relative isolate flex h-full min-h-0 flex-1 flex-col">
			{scheduled ? (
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
			) : (
				<Header title="New session" status={starting ? "Starting omp…" : undefined}>
					{choosesMachine && machines.length > 0 && (
						<MachinePicker
							machines={machines}
							value={onMachine?.machine ?? null}
							disabled={starting}
							onChange={next => setRemote(next === null ? null : { machine: next, cwd: null })}
						/>
					)}
					{projectPill}
					{privacy}
				</Header>
			)}
			{error !== null && (
				<p role="alert" className="border-b border-border px-6 py-2 text-xs text-destructive">
					{scheduled ? `Not sent: ${error}` : error}
				</p>
			)}
			{scheduled ? (
				<EmptyConversation title={`Scheduled in ${name}`}>
					It starts at its time as Start session would start it. Edit the message, model, skill, directory, or branch, then save; the clock moves its time.
				</EmptyConversation>
			) : (
				<>
					<NewSessionBackdrop />
					<NewSessionWelcome folder={name} isPrivate={isPrivate} project={project} />
				</>
			)}
			{/* The composer docks at the page's bottom, with the project picker left of the model; only a scheduled start shows the branch. */}
			{/* The pickers sit inside the composer, so a pick hands the focus back to its text box. */}
			{composer}
		</div>
	);
}

/** The value {@link MachinePicker} gives this computer; a machine's id is never empty. */
const HERE = "";

/** Why a new session cannot start on `machine` now, as its menu item and the composer's note say it; `null` while it is online. */
function unavailable({ name, state }: MachineView): { label: string; note: string } | null {
	switch (state.kind) {
		case "online":
			return null;
		case "checking":
			return { label: "Checking", note: `Checking whether ${name} answers.` };
		case "offline":
			return { label: "Offline", note: `${name} is offline.` };
		case "needs-update":
			return { label: "Needs update", note: `${name} runs another build of omp-agents; update it to start sessions there.` };
		default: {
			const never: never = state;
			return never;
		}
	}
}

/** Where the draft starts: this computer, or a paired machine that is online; the others show why not, disabled. */
function MachinePicker({ machines, value, disabled, onChange }: { machines: MachineView[]; value: string | null; disabled: boolean; onChange: (machine: string | null) => void }) {
	const items = [{ value: HERE, label: "This computer" }, ...machines.map(({ id, name }) => ({ value: id, label: name }))];
	return (
		<Select<string> items={items} value={value ?? HERE} onValueChange={next => onChange(next ? next : null)} disabled={disabled}>
			<SelectTrigger aria-label="Machine" className="w-fit">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectItem value={HERE}>This computer</SelectItem>
				{machines.map(machine => {
					const away = unavailable(machine);
					return (
						<SelectItem key={machine.id} value={machine.id} disabled={away !== null}>
							{machine.name}
							{away && <span className="text-muted-foreground"> · {away.label}</span>}
						</SelectItem>
					);
				})}
			</SelectContent>
		</Select>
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

/** What a new session's empty page says above the docked composer: the omp mark, the project it joins, then a serif question naming where the work happens. */
function NewSessionWelcome({ folder, isPrivate, project }: { folder: string; isPrivate: boolean; project: string | null }) {
	return (
		<div className="m-auto flex w-full max-w-conversation flex-col items-center px-6 py-10 text-center" data-empty-conversation>
			{isPrivate ? <IconLock aria-hidden="true" className="size-7" /> : <AppMark className="size-8" />}
			{project !== null && (
				<Tooltip content={project}>
					<p className="mt-5 inline-flex max-w-full items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-sm font-medium">
						<IconFlag1 aria-hidden="true" className="size-4 shrink-0" />
						<span className="truncate">{project}</span>
					</p>
				</Tooltip>
			)}
			<h2 className={cn("max-w-lg font-serif text-[2rem] leading-tight font-normal tracking-tight text-balance", project === null ? "mt-5" : "mt-3")}>
				What should we work on in <span className="underline decoration-primary/40 decoration-2 underline-offset-[6px]">{folder}</span>?
			</h2>
			{isPrivate && <p className="mt-3 max-w-sm text-sm text-pretty text-muted-foreground">{PRIVATE_NOTE}</p>}
		</div>
	);
}
