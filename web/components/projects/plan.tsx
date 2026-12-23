/**
 * A project's plan as its page's checklist: how far it is, the step up next to mark done or start a session on, and each top-level step as a group to fold
 * with its sub-steps and their count, open groups first. A toolbar that stays on screen hides done steps, folds every
 * group, and picks several steps with **Select** to hand to a new session with **Start session**; a step's play button
 * hands it alone. A step a session works on names that session, and whether it runs; Up next passes over one that runs.
 * The Pilot's controls sit on the progress line, or under the empty plan's note, and start, stop, and tune the project's Pilot.
 * A paired machine's plan ticks and edits its steps and shows its Pilot, but starts neither a session nor a Pilot, which run on that machine.
 */
import { IconCheckmark1, IconChevronRightSmall, IconParagraph, IconPlay, IconPlusSmall } from "central-icons";
import { useMemo, useRef, useState } from "react";
import { collapseSpaces } from "../../../src/shared/collapse-spaces";
import { planProgress, type Project, type ProjectStep, type StepGroup, stepGroups, stepNumbers, upNext } from "../../../src/shared/projects";
import { Button } from "@/components/ui/button";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { appendToComposer, NEW_DRAFT_KEY } from "../../composer-drafts";
import { useStableOrder } from "../../hooks/use-stable-order";
import { sessionLabel } from "../../labels";
import { shortcutLabels, useShortcuts } from "../../shortcuts";
import { offerUndo } from "../toaster";
import { useDashboardActions } from "../dashboard-context";
import { AddLine, EmptyNote, type OnProjectChange, PROJECT_UNDO, type ProjectSessions, RemoveButton, RowAction, type SessionRef, SessionLink } from "./parts";
import { PilotControls, PilotStartError, RemotePilot, usePilotStart } from "./pilot";
import { StepInput } from "./step-input";
import { stepsPrompt } from "./steps-prompt";

/** The steps picked for a new session, or `null` while the plan is not selecting. */
type Selection = ReadonlySet<string> | null;

export function Plan({ project, sessions, readOnly, onChange }: { project: Project; sessions: ProjectSessions; readOnly: boolean; onChange: OnProjectChange }) {
	const projectId = project.id;
	const { openNewSession } = useDashboardActions();
	// Groups keep the order the page opened with, a group finished meanwhile staying in place; the next visit moves finished ones last.
	const groups = useStableOrder(
		useMemo(() => stepGroups(project.steps), [project.steps]),
		group => group.step.id,
		projectId,
	);
	const running = useMemo(() => new Set(sessions.hosts.map(host => host.sessionId)), [sessions.hosts]);
	const next = upNext(groups, running);
	const pilotStart = usePilotStart(projectId);
	const canStart = !readOnly && sessions.machineName === undefined;
	const pilot = sessions.machineName !== undefined ? <RemotePilot project={project} sessions={sessions} /> : canStart && <PilotControls project={project} sessions={sessions} start={pilotStart} onChange={onChange} />;
	const pilotError = canStart && <PilotStartError error={pilotStart.error} />;
	// Counts the steps work happens on, so a step with sub-steps counts once per sub-step, not once more for itself.
	const { done: doneCount, total: leafTotal } = planProgress(project.steps);
	const total = project.steps.length;
	const percent = leafTotal === 0 ? 0 : Math.round((doneCount / leafTotal) * 100);
	const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(next ? [next.group.step.id] : []));
	const [hideDone, setHideDone] = useState(false);
	const [selection, setSelection] = useState<Selection>(null);
	const [addingUnder, setAddingUnder] = useState<string | null>(null);
	const numbers = useMemo(() => stepNumbers(project.steps), [project.steps]);
	const selecting = selection !== null && !readOnly;
	const shown = hideDone ? groups.filter(group => !group.complete) : groups;
	const foldable = shown.filter(group => group.subSteps.length > 0);
	const allExpanded = foldable.length > 0 && foldable.every(group => expanded.has(group.step.id));
	const subStepsOf = (step: ProjectStep): ProjectStep[] => project.steps.filter(each => each.parentId === step.id);
	const withSubSteps = (step: ProjectStep): string[] => [step.id, ...subStepsOf(step).map(each => each.id)];
	const remove = (step: ProjectStep): void => {
		// A step and its sub-steps sit together in the plan, so one change puts them back where they were, as they were.
		const index = project.steps.indexOf(step);
		const removed = [step, ...subStepsOf(step)];
		onChange({ op: "remove-step", projectId, stepId: step.id });
		offerUndo(PROJECT_UNDO, `Removed “${step.text}”`, () => onChange({ op: "restore-steps", projectId, index, steps: removed }));
	};
	// Picking a step picks its sub-steps with it, so a session handed a step gets the whole of it.
	const toggle = (step: ProjectStep): void =>
		setSelection(current => {
			const picked = new Set(current);
			const on = !picked.has(step.id);
			for (const id of withSubSteps(step)) on ? picked.add(id) : picked.delete(id);
			return picked;
		});
	const startSession = (stepIds: ReadonlySet<string>): void => {
		const prompt = stepsPrompt(project, stepIds);
		if (prompt === null) return;
		appendToComposer(NEW_DRAFT_KEY, prompt);
		setSelection(null);
		openNewSession({ projectId, stepIds: [...stepIds] });
	};
	const setOpen = (id: string, open: boolean): void =>
		setExpanded(current => {
			const next = new Set(current);
			open ? next.add(id) : next.delete(id);
			return next;
		});
	/** The step of the plan row holding the focus, if any. */
	const focusedStep = (): ProjectStep | null => {
		const id = document.activeElement?.closest<HTMLElement>("[data-step-id]")?.dataset.stepId;
		return project.steps.find(step => step.id === id) ?? null;
	};
	const markNextDone = (): void => {
		if (!next) return;
		const after = upNext(stepGroups(project.steps.map(step => (step.id === next.step.id ? { ...step, done: true } : step))), running);
		if (after) setOpen(after.group.step.id, true);
		onChange({ op: "set-step", projectId, stepId: next.step.id, done: true });
	};
	// j/k and the arrows step through the plan's rows; x ticks the focused step, else Up next; ⌘↩ starts a session on it.
	const focusRow = (by: 1 | -1): false | undefined => {
		const rows = [...document.querySelectorAll<HTMLButtonElement>("[data-step-id] [data-step-text]")];
		if (rows.length === 0) return false;
		const at = rows.findIndex(row => row === document.activeElement?.closest("[data-step-id]")?.querySelector("[data-step-text]"));
		const target = at < 0 ? rows[by === 1 ? 0 : rows.length - 1] : rows[at + by];
		target?.focus();
		target?.scrollIntoView({ block: "nearest" });
	};
	useShortcuts({
		projectsNext: () => focusRow(1),
		projectsPrevious: () => focusRow(-1),
		projectsTickStep: () => {
			if (readOnly || selecting) return false;
			const step = focusedStep();
			if (step) return void onChange({ op: "set-step", projectId, stepId: step.id, done: !step.done });
			if (!next) return false;
			markNextDone();
		},
		projectsStartSession: () => {
			if (!canStart) return false;
			if (selecting) return selection.size === 0 ? false : startSession(selection);
			const step = focusedStep() ?? next?.step;
			if (!step || step.done) return false;
			startSession(new Set(withSubSteps(step)));
		},
	});
	/** The session step `step` names; none for one that ended on a paired machine, which neither names nor opens here. */
	const sessionOf = ({ sessionId }: ProjectStep): SessionRef | null => {
		if (sessionId === undefined || (sessions.machineName !== undefined && !running.has(sessionId))) return null;
		return { id: sessionId, ...sessionLabel(sessionId, sessions) };
	};
	const row = (step: ProjectStep, group: StepGroup | null) => (
		<PlanRow
			key={step.id}
			projectId={projectId}
			step={step}
			session={sessionOf(step)}
			number={numbers.get(step.id) ?? ""}
			readOnly={readOnly}
			picked={selecting ? (selection?.has(step.id) ?? false) : null}
			onPick={() => toggle(step)}
			onChange={onChange}
			onRemove={() => remove(step)}
			onAddSubStep={
				group
					? () => {
							setOpen(step.id, true);
							setAddingUnder(step.id);
						}
					: null
			}
			onStart={canStart ? () => startSession(new Set(withSubSteps(step))) : null}
			gutter={foldable.length > 0}
			fold={
				group && group.subSteps.length > 0
					? { open: expanded.has(step.id), done: group.done, total: group.subSteps.length, onToggle: () => setOpen(step.id, !expanded.has(step.id)) }
					: null
			}
		/>
	);
	return (
		<>
			{total > 0 && (
				<div className="flex flex-col gap-4 px-4 pt-3">
					<div className="flex flex-col gap-2">
						<div className="flex flex-wrap items-baseline gap-2">
							<span className="text-3xl leading-none font-medium tracking-tight tabular-nums">{percent}%</span>
							<span className="text-sm text-muted-foreground">done</span>
							<span className="ml-auto text-sm text-muted-foreground tabular-nums">
								{doneCount} of {leafTotal} steps
							</span>
							{pilot}
						</div>
						{pilotError}
						<div
							role="progressbar"
							aria-label="Plan progress"
							aria-valuemin={0}
							aria-valuemax={leafTotal}
							aria-valuenow={doneCount}
							aria-valuetext={`${doneCount} of ${leafTotal} steps done`}
							className="h-2 overflow-hidden rounded-full bg-muted"
						>
							<div className={cn("h-full rounded-full transition-[width] duration-300", readOnly ? "bg-muted-foreground" : "bg-success")} style={{ width: `${percent}%` }} />
						</div>
					</div>
					{next && (
						<section aria-label="Up next" className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-accent/40 py-3 pr-3 pl-4 @xl:flex-row @xl:items-center">
							<div className="flex min-w-0 flex-1 flex-col gap-0.5">
								<span className="truncate text-xs text-muted-foreground">
									Up next · {next.step === next.group.step ? `Step ${numbers.get(next.step.id) ?? ""}` : `${numbers.get(next.step.id) ?? ""} in ${next.group.step.text}`}
								</span>
								<span className="text-sm font-medium text-pretty break-words">{next.step.text}</span>
							</div>
							{!readOnly && (
								<div className="flex shrink-0 flex-wrap items-center gap-2">
									<Tooltip content="Mark Up next done" shortcut={shortcutLabels("projectsTickStep")} delayDuration={QUICK_TOOLTIP_DELAY}>
										<Button {...activityControl("projects.step.toggle")} variant="outline" size="compact" leadingIcon={IconCheckmark1} onClick={markNextDone}>
											Mark done
										</Button>
									</Tooltip>
									{canStart && (
										<Tooltip content="Start a session on Up next" shortcut={shortcutLabels("projectsStartSession")} delayDuration={QUICK_TOOLTIP_DELAY}>
											<Button {...activityControl("projects.step.start")} size="compact" leadingIcon={IconPlay} onClick={() => startSession(new Set(withSubSteps(next.step)))}>
												Start session
											</Button>
										</Tooltip>
									)}
								</div>
							)}
						</section>
					)}
				</div>
			)}
			<section aria-label="Plan" className="flex min-w-0 flex-col">
				{(selecting || total > 0) && <div className="flex h-11 items-center gap-2 px-4">
					{selecting ? (
						<>
							<span className="min-w-0 truncate text-xs text-muted-foreground tabular-nums">{selection.size === 0 ? "Pick the steps a new session works on" : `${selection.size} selected`}</span>
							<div className="ml-auto flex shrink-0 items-center gap-2">
								<Button {...activityControl("projects.step.select")} variant="ghost" size="xs" aria-pressed onClick={() => setSelection(null)}>
									Cancel
								</Button>
								<Tooltip content="Start a session on the selected steps" shortcut={shortcutLabels("projectsStartSession")} disabled={selection.size === 0}>
									<Button {...activityControl("projects.step.start")} size="compact" leadingIcon={IconPlay} disabled={selection.size === 0} onClick={() => startSession(selection)}>
										Start session
									</Button>
								</Tooltip>
							</div>
						</>
					) : (
						total > 0 && (
							<div className="-ml-2 flex items-center gap-1">
								{foldable.length > 0 && (
									<Button variant="ghost" size="xs" onClick={() => setExpanded(allExpanded ? new Set() : new Set(foldable.map(group => group.step.id)))}>
										{allExpanded ? "Collapse all" : "Expand all"}
									</Button>
								)}
								<Button variant="ghost" size="xs" aria-pressed={hideDone} className="aria-pressed:bg-accent" onClick={() => setHideDone(!hideDone)}>
									Hide done
									<span className="ml-1.5 text-muted-foreground tabular-nums">{project.steps.filter(step => step.done).length}</span>
								</Button>
								{canStart && (
									<Button {...activityControl("projects.step.select")} variant="outline" size="xs" onClick={() => setSelection(new Set())}>
										Select
									</Button>
								)}
							</div>
						)
					)}
				</div>}
				<div className={cn("flex flex-col", total > 0 && "border-y border-border")}>
					{shown.length === 0 ? (
						<>
							<EmptyNote>{total > 0 ? "Every step is done." : readOnly ? "This plan has no steps." : `Break the goal into steps${canStart ? ", or start a Pilot to plan and run them" : ""}. Every session in the project reads the plan at its start and ticks what it finishes.`}</EmptyNote>
							{total === 0 && pilot && (
								<div className="flex flex-col items-start gap-2 px-4 pb-3">
									{pilot}
									{pilotError}
								</div>
							)}
						</>
					) : (
						<ul className="flex flex-col">
							{shown.map(group => {
								const open = expanded.has(group.step.id) || addingUnder === group.step.id;
								const subSteps = hideDone ? group.subSteps.filter(step => !step.done) : group.subSteps;
								return (
									<li key={group.step.id} className="flex flex-col border-b border-border last:border-b-0">
										<ul className="flex flex-col">
											{row(group.step, group)}
											{open && subSteps.map(step => row(step, null))}
											{addingUnder === group.step.id && !selecting && (
												<AddSubStep onAdd={text => onChange({ op: "add-step", projectId, stepId: crypto.randomUUID(), text, parentId: group.step.id })} onClose={() => setAddingUnder(null)} />
											)}
										</ul>
									</li>
								);
							})}
						</ul>
					)}
					{!readOnly && !selecting && <AddLine control="projects.step.add" label="Add a step" onAdd={text => onChange({ op: "add-step", projectId, stepId: crypto.randomUUID(), text })} />}
				</div>
			</section>
		</>
	);
}

/** A group header's fold: whether its sub-steps show, and how many of them are done. */
interface Fold {
	open: boolean;
	done: number;
	total: number;
	onToggle: () => void;
}

interface PlanRowProps {
	projectId: string;
	step: ProjectStep;
	/** The session working on the step, with its name and its live host while it runs; `null` for none. */
	session: SessionRef | null;
	number: string;
	readOnly: boolean;
	/** Whether the step is picked while the plan is selecting, else `null`, when its box ticks it. */
	picked: boolean | null;
	onPick: () => void;
	onChange: OnProjectChange;
	onRemove: () => void;
	/** Opens the field that adds a sub-step under it; `null` for a sub-step, which holds none. */
	onAddSubStep: (() => void) | null;
	/** Starts a session in the project on this step and its sub-steps; `null` where none can start. */
	onStart: (() => void) | null;
	/** The fold of a top-level step that has sub-steps, else `null`. */
	fold: Fold | null;
	/** Whether a top-level step without a fold keeps the chevron's space, so its box lines up with those that fold. */
	gutter: boolean;
}

/**
 * A step of the plan: a box that ticks it, or picks it while the plan is selecting, its text, which a click edits, and
 * its number in the plan; a top-level step heads its group, with a chevron that folds it and its sub-steps' count.
 */
function PlanRow({ projectId, step, session, number, readOnly, picked, onPick, onChange, onRemove, onAddSubStep, onStart, fold, gutter }: PlanRowProps) {
	const [editing, setEditing] = useState(false);
	const [describing, setDescribing] = useState(false);
	const selecting = picked !== null;
	const save = (text: string): void => {
		const line = collapseSpaces(text);
		if (line && line !== step.text) onChange({ op: "edit-step", projectId, stepId: step.id, text: line });
		setEditing(false);
	};
	const subStep = step.parentId !== undefined;
	return (
		<li
			data-step-id={step.id}
			className={cn(
				"group/item flex min-h-10 items-start gap-3 py-2 pr-4 text-sm leading-snug hover:bg-accent/50",
				subStep ? "border-t border-border/50 pl-[4.5rem]" : cn("min-h-11 py-2.5", gutter ? "pl-3" : "pl-4"),
				picked && "bg-accent/50",
			)}
		>
			{!subStep &&
				(fold ? (
					<button
						type="button"
						aria-expanded={fold.open}
						aria-label={`${fold.open ? "Hide" : "Show"} the sub-steps of “${step.text}”`}
						onClick={fold.onToggle}
						className="-mr-1 inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-4"
					>
						<IconChevronRightSmall className={cn("transition-transform duration-150", fold.open && "rotate-90")} />
					</button>
				) : (
					gutter && <span className="-mr-1 size-5 shrink-0" aria-hidden />
				))}
			{selecting ? (
				<button
					{...activityControl("projects.step.select")}
					type="button"
					role="checkbox"
					aria-checked={picked}
					aria-label={`${picked ? "Unselect" : "Select"} “${step.text}”`}
					onClick={onPick}
					className={cn(
						"inline-flex size-5 shrink-0 items-center justify-center rounded-full border outline-none focus-visible:ring-2 focus-visible:ring-ring",
						picked ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-accent",
					)}
				>
					{picked && <IconCheckmark1 className="size-3.5" />}
				</button>
			) : (
				<button
					{...activityControl("projects.step.toggle")}
					type="button"
					role="checkbox"
					aria-checked={step.done}
					aria-label={`${step.done ? "Untick" : "Tick"} “${step.text}”`}
					disabled={readOnly}
					onClick={() => onChange({ op: "set-step", projectId, stepId: step.id, done: !step.done })}
					className={cn(
						"inline-flex size-5 shrink-0 items-center justify-center rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
						step.done ? "border-foreground bg-foreground text-background" : "border-border bg-background enabled:hover:bg-accent",
					)}
				>
					{step.done && <IconCheckmark1 className="size-3.5" />}
				</button>
			)}
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				{editing && !selecting ? (
					<StepInput
						initial={step.text}
						label="Step"
						onKey={(key, text) => {
							if (key === "enter") save(text);
							else if (key === "escape") setEditing(false);
							else return false;
							return true;
						}}
						onLeave={save}
					/>
				) : (
					<button
						data-step-text
						{...activityControl(selecting ? "projects.step.select" : "projects.step.edit")}
						type="button"
						disabled={readOnly}
						onClick={() => (selecting ? onPick() : setEditing(true))}
						className={cn("min-w-0 rounded-sm text-left break-words", !subStep && "font-medium", step.done && "font-normal text-muted-foreground line-through")}
					>
						{step.text}
					</button>
				)}
				{describing && !selecting ? (
					<StepDescription
						initial={step.description ?? ""}
						onDone={text => {
							if (text !== undefined && text !== (step.description ?? "")) onChange({ op: "set-step-description", projectId, stepId: step.id, description: text });
							setDescribing(false);
						}}
					/>
				) : (
					step.description && (
						<button
							{...activityControl("projects.step.describe")}
							type="button"
							disabled={readOnly || selecting}
							onClick={() => setDescribing(true)}
							className="min-w-0 rounded-sm text-left text-xs leading-relaxed font-normal break-words whitespace-pre-line text-muted-foreground"
						>
							{step.description}
						</button>
					)
				)}
			</div>
			{session && !editing && <SessionLink session={session} />}
			{!readOnly && !editing && !selecting && (
				<span className="flex max-w-0 shrink-0 overflow-hidden group-focus-within/item:max-w-none group-hover/item:max-w-none pointer-coarse:max-w-none">
					{onStart && !step.done && <RowAction control="projects.step.start" tooltip="Start a session on this step" label={`Start a session on “${step.text}”`} icon={IconPlay} onClick={onStart} />}
					{!step.description && !describing && (
						<RowAction control="projects.step.describe" tooltip="Add a description" label={`Add a description to “${step.text}”`} icon={IconParagraph} onClick={() => setDescribing(true)} />
					)}
					{onAddSubStep && <RowAction control="projects.step.add-sub" tooltip="Add a sub-step" label={`Add a sub-step under “${step.text}”`} icon={IconPlusSmall} onClick={onAddSubStep} />}
					<RemoveButton control="projects.step.remove" label={`Remove the step “${step.text}”${onAddSubStep ? " and its sub-steps" : ""}`} onClick={onRemove} />
				</span>
			)}
			{fold ? (
				<span className="flex h-5 w-24 shrink-0 items-center justify-end gap-2 text-xs text-muted-foreground tabular-nums">
					<span className="h-1.5 w-12 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
						<span className="block h-full rounded-full bg-success" style={{ width: `${(fold.done / fold.total) * 100}%` }} />
					</span>
					{fold.done}/{fold.total}
				</span>
			) : (
				<span className="shrink-0 pt-px text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">{step.done ? "Done" : subStep ? number : `Step ${number}`}</span>
			)}
		</li>
	);
}

/** The field a step's description is typed into: several lines; leaving it saves, trimmed; Escape drops the draft. */
function StepDescription({ initial, onDone }: { initial: string; onDone: (text: string | undefined) => void }) {
	const [text, setText] = useState(initial);
	const dropped = useRef(false);
	return (
		<textarea
			// biome-ignore lint/a11y/noAutofocus: the field opens on the click that asked for it
			autoFocus
			aria-label="Step description"
			placeholder="What the step covers, and when it is done"
			rows={2}
			value={text}
			onChange={event => setText(event.target.value)}
			onKeyDown={event => {
				if (event.key !== "Escape") return;
				dropped.current = true;
				event.currentTarget.blur();
			}}
			onBlur={() => onDone(dropped.current ? undefined : text.trim())}
			className="-mx-1 field-sizing-content min-h-10 resize-none rounded-sm bg-transparent px-1 text-xs leading-relaxed font-normal text-foreground outline-none ring-1 ring-ring/40 placeholder:text-muted-foreground"
		/>
	);
}

/** The field under a step that adds sub-steps to it: Enter adds one and empties for the next; Escape, or leaving it empty, closes it. */
function AddSubStep({ onAdd, onClose }: { onAdd: (text: string) => void; onClose: () => void }) {
	const [added, setAdded] = useState(0);
	const add = (text: string): boolean => {
		const line = collapseSpaces(text);
		if (!line) return false;
		onAdd(line);
		return true;
	};
	return (
		<li className="flex min-h-10 items-center gap-3 border-t border-border/50 py-2 pr-4 pl-[4.5rem] text-sm leading-snug">
			<span className="size-5 shrink-0 rounded-md border border-dashed border-border" aria-hidden />
			<StepInput
				key={added}
				initial=""
				label="New sub-step"
				onKey={(key, text) => {
					if (key === "enter") {
						if (add(text)) setAdded(count => count + 1);
						else onClose();
					} else if (key === "escape") onClose();
					else return false;
					return true;
				}}
				onLeave={text => {
					add(text);
					onClose();
				}}
			/>
		</li>
	);
}
