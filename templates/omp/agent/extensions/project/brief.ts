// What the `project` extension reads of the dashboard's project list, and the brief a session in a project gets.
// The kit cannot import the dashboard's `src/`, so this keeps its own copy of the file's shape, the changes, the reducer
// that folds in the changes still waiting in the inbox, and the length limits of `src/shared/projects.ts`;
// `templates/omp/project-brief.test.ts` fails when they drift.
// The dashboard server alone writes the file, and parses every change before it does.

export interface Step {
	id: string;
	text: string;
	description?: string;
	done: boolean;
	parentId?: string;
	sessionId?: string;
}

export interface LogEntry {
	at: string;
	sessionId?: string;
	text: string;
}

export interface Project {
	id: string;
	name: string;
	goal: string;
	steps: Step[];
	decisions: string[];
	log: LogEntry[];
	sessionIds: string[];
	archivedAt?: string;
	workspace?: string;
	pilot?: Pilot;
	notifyWhenDone?: boolean;
}

/** A project's Pilot: the session that drives the plan, starting at most `maxSessions` step sessions at once. */
export interface Pilot {
	sessionId: string;
	paused: boolean;
	maxSessions: number;
}

/** A change a session leaves in the project inbox: any change the Projects page makes, on any project, but setting its Pilot, which the inbox refuses. */
export type ProjectChange =
	| { op: "create"; id: string; name: string; goal: string; at: string; workspace?: string }
	| { op: "rename"; projectId: string; name: string }
	| { op: "set-goal"; projectId: string; goal: string }
	| { op: "set-workspace"; projectId: string; workspace: string | null }
	| { op: "set-notify-when-done"; projectId: string; on: boolean }
	| { op: "archive"; projectId: string; at: string }
	| { op: "restore"; projectId: string }
	| { op: "delete"; projectId: string }
	| { op: "add-step"; projectId: string; stepId: string; text: string; parentId?: string; description?: string }
	| { op: "set-step"; projectId: string; stepId: string; done: boolean }
	| { op: "edit-step"; projectId: string; stepId: string; text: string }
	| { op: "set-step-description"; projectId: string; stepId: string; description: string }
	| { op: "remove-step"; projectId: string; stepId: string }
	| { op: "restore-steps"; projectId: string; index: number; steps: Step[] }
	| { op: "claim-steps"; projectId: string; stepIds: string[]; sessionId: string }
	| { op: "add-decision"; projectId: string; text: string }
	| { op: "remove-decision"; projectId: string; text: string }
	| { op: "log"; projectId: string; at: string; sessionId?: string; text: string }
	| { op: "join"; projectId: string; sessionId: string }
	| { op: "leave"; sessionId: string }
	| { op: "release-steps"; sessionId: string };

/** The characters a project's name holds at most. */
export const MAX_NAME = 200;
/** The characters a goal, a step, a decision, or a log line holds at most. */
export const MAX_TEXT = 4000;
/** The log lines a project keeps at most, the newest ones. */
export const MAX_LOG = 500;

/** The log lines a brief shows, the newest ones. */
export const BRIEF_LOG_LINES = 10;

const isProject = (value: unknown): value is Project => {
	const project = value as Partial<Record<keyof Project, unknown>> | null;
	return (
		typeof project === "object" &&
		project !== null &&
		typeof project.id === "string" &&
		typeof project.name === "string" &&
		typeof project.goal === "string" &&
		[project.steps, project.decisions, project.log, project.sessionIds].every(Array.isArray)
	);
};

/** The projects in what the project list file holds, less any malformed one; none for a missing or unreadable file. */
export function projectsIn(file: unknown): Project[] {
	const projects = (file as { projects?: unknown } | null)?.projects;
	return Array.isArray(projects) ? projects.filter(isProject) : [];
}

/** `steps` with `restored` put back at flat `index`, less the ids it holds, each sub-step in its parent's group; `steps` itself when one nests wrong. */
function withRestored(steps: Step[], index: number, restored: readonly Step[]): Step[] {
	const ids = new Set(steps.map(step => step.id));
	const added = restored.filter(step => !ids.has(step.id) && ids.add(step.id));
	const all = steps.toSpliced(Math.min(Math.max(index, 0), steps.length), 0, ...added);
	const byId = new Map(all.map(step => [step.id, step]));
	const nestsWrong = added.some(step => step.parentId !== undefined && (!byId.has(step.parentId) || byId.get(step.parentId)?.parentId !== undefined));
	if (added.length === 0 || nestsWrong) return steps;
	return all.filter(step => step.parentId === undefined).flatMap(top => [top, ...all.filter(step => step.parentId === top.id)]);
}

/** `project` after `change`, which names it, as the dashboard's reducer makes it. */
function editProject(project: Project, change: Exclude<ProjectChange, { op: "create" | "delete" | "join" | "leave" | "release-steps" }>): Project {
	switch (change.op) {
		case "rename":
			return { ...project, name: change.name };
		case "set-goal":
			return { ...project, goal: change.goal };
		case "set-workspace": {
			const { workspace: _, ...everywhere } = project;
			return change.workspace ? { ...project, workspace: change.workspace } : everywhere;
		}
		case "set-notify-when-done": {
			const { notifyWhenDone: _, ...off } = project;
			return change.on ? { ...project, notifyWhenDone: true } : off;
		}
		case "archive":
			return { ...project, archivedAt: project.archivedAt ?? change.at };
		case "restore": {
			const { archivedAt: _, ...open } = project;
			return open;
		}
		case "add-step": {
			if (project.steps.some(step => step.id === change.stepId)) return project;
			const step: Step = {
				id: change.stepId,
				text: change.text,
				...(change.description ? { description: change.description } : {}),
				done: false,
				...(change.parentId ? { parentId: change.parentId } : {}),
			};
			if (step.parentId === undefined) return { ...project, steps: [...project.steps, step] };
			const parent = project.steps.find(each => each.id === step.parentId);
			if (!parent || parent.parentId !== undefined) return project;
			const after = project.steps.findLastIndex(each => each.id === parent.id || each.parentId === parent.id);
			return { ...project, steps: project.steps.toSpliced(after + 1, 0, step) };
		}
		case "set-step":
			return { ...project, steps: project.steps.map(step => (step.id === change.stepId ? { ...step, done: change.done } : step)) };
		case "edit-step":
			return { ...project, steps: project.steps.map(step => (step.id === change.stepId ? { ...step, text: change.text } : step)) };
		case "set-step-description":
			return {
				...project,
				steps: project.steps.map(step => {
					if (step.id !== change.stepId) return step;
					const { description: _, ...bare } = step;
					return change.description ? { ...bare, description: change.description } : bare;
				}),
			};
		case "remove-step":
			return { ...project, steps: project.steps.filter(step => step.id !== change.stepId && step.parentId !== change.stepId) };
		case "restore-steps":
			return { ...project, steps: withRestored(project.steps, change.index, change.steps) };
		case "claim-steps":
			return { ...project, steps: project.steps.map(step => (change.stepIds.includes(step.id) ? { ...step, sessionId: change.sessionId } : step)) };
		case "add-decision":
			return project.decisions.includes(change.text) ? project : { ...project, decisions: [...project.decisions, change.text] };
		case "remove-decision":
			return { ...project, decisions: project.decisions.filter(text => text !== change.text) };
		case "log": {
			const entry: LogEntry = { at: change.at, ...(change.sessionId ? { sessionId: change.sessionId } : {}), text: change.text };
			const same = (each: LogEntry) => each.at === entry.at && each.sessionId === entry.sessionId && each.text === entry.text;
			return project.log.some(same) ? project : { ...project, log: [...project.log, entry].slice(-MAX_LOG) };
		}
	}
}

/** `projects` after `change`; one the dashboard would refuse, such as an edit of a project it lacks, changes nothing. */
function applyChange(projects: Project[], change: ProjectChange): Project[] {
	switch (change.op) {
		case "create":
			return projects.some(project => project.id === change.id)
				? projects
				: [...projects, { id: change.id, name: change.name, goal: change.goal, steps: [], decisions: [], log: [], sessionIds: [], ...(change.workspace ? { workspace: change.workspace } : {}) }];
		case "delete":
			return projects.filter(project => project.id !== change.projectId);
		case "join":
			if (!projects.some(project => project.id === change.projectId)) return projects;
			return projects.map(project => {
				if (project.id !== change.projectId) return { ...project, sessionIds: project.sessionIds.filter(id => id !== change.sessionId) };
				return project.sessionIds.includes(change.sessionId) ? project : { ...project, sessionIds: [...project.sessionIds, change.sessionId] };
			});
		case "leave":
			return projects.map(project => ({ ...project, sessionIds: project.sessionIds.filter(id => id !== change.sessionId) }));
		case "release-steps":
			return projects.map(project => ({
				...project,
				steps: project.steps.map(step => {
					if (step.done || step.sessionId !== change.sessionId) return step;
					const { sessionId: _, ...free } = step;
					return free;
				}),
			}));
		default:
			return projects.map(project => (project.id === change.projectId ? editProject(project, change) : project));
	}
}

/**
 * `projects` with the changes still `waiting` in the inbox, which the dashboard has not applied, folded over them in order,
 * so a session sees a project it just created or joined, and ticks a step it just added, while the dashboard is down.
 */
export const withWaiting = (projects: readonly Project[], waiting: readonly ProjectChange[]): Project[] => waiting.reduce(applyChange, [...projects]);

/** The open project session `sessionId` is in. */
export const projectOfSession = (projects: readonly Project[], sessionId: string): Project | null =>
	projects.find(project => project.archivedAt === undefined && project.sessionIds.includes(sessionId)) ?? null;

/** Why a change naming no project fails in a session in none: lists the open projects, so the agent can retry with one. */
export function noProjectError(projects: readonly Project[]): string {
	const open = projects.filter(project => project.archivedAt === undefined);
	if (open.length === 0) return "This session is in no open project, and no project is open; create one, or name an archived one with projectId, from project_list.";
	return `This session is in no open project; name one with projectId: ${open.map(project => `${project.name} (id ${project.id})`).join(", ")}.`;
}

/** The project `named` names, archived ones included: by id, else by its name, ignoring case; an error when none or several match. */
export function findProject(projects: readonly Project[], named: string): { project: Project } | { error: string } {
	const wanted = named.trim();
	const byId = projects.find(project => project.id === wanted);
	if (byId) return { project: byId };
	const byName = projects.filter(project => project.name.toLowerCase() === wanted.toLowerCase());
	if (byName.length === 1) return { project: byName[0]! };
	if (byName.length > 1) return { error: `Several projects are named "${wanted}"; name one by its id: ${byName.map(project => project.id).join(", ")}.` };
	return { error: `No project has the id or name "${wanted}"; project_list lists them.` };
}

/** Item `named` of `items`: its 1-based number in the brief, or its exact text. */
function findItem<T>(items: readonly T[], named: string, textOf: (item: T) => string): T | null {
	const wanted = named.trim();
	const index = /^\d+$/.test(wanted) ? Number(wanted) - 1 : -1;
	return items[index] ?? items.find(item => textOf(item) === wanted) ?? null;
}

/** Each step's number in the brief's plan: `2` for the second top-level step, `2.1` for the first sub-step under that one. */
export function stepNumbers(steps: readonly Step[]): Map<string, string> {
	const numbers = new Map<string, string>();
	const subSteps = new Map<string, number>();
	let top = 0;
	for (const step of steps) {
		if (step.parentId === undefined) {
			top += 1;
			numbers.set(step.id, String(top));
			continue;
		}
		const count = (subSteps.get(step.parentId) ?? 0) + 1;
		subSteps.set(step.parentId, count);
		numbers.set(step.id, `${numbers.get(step.parentId)}.${count}`);
	}
	return numbers;
}

/** Step `named` of `project`: its number in the brief's plan, such as `2` or `2.1`, or its exact text. */
export function findStep(project: Project, named: string): Step | null {
	const wanted = named.trim().replace(/\.$/, "");
	const numbers = stepNumbers(project.steps);
	return project.steps.find(step => numbers.get(step.id) === wanted) ?? project.steps.find(step => step.text === named.trim()) ?? null;
}

/** A step a session claimed and has not ticked, with its project and its number in that project's plan. */
export interface Claim {
	project: Project;
	step: Step;
	number: string;
}

/** The steps session `sessionId` claimed and has not ticked, in the open projects, in plan order. */
export function untickedClaims(projects: readonly Project[], sessionId: string): Claim[] {
	return projects.flatMap(project => {
		if (project.archivedAt !== undefined) return [];
		const numbers = stepNumbers(project.steps);
		return project.steps.flatMap(step => (!step.done && step.sessionId === sessionId ? [{ project, step, number: numbers.get(step.id) ?? "?" }] : []));
	});
}

/** Why session `sessionId` may not tick `step`: another session holds it, and only that one or the project's Pilot knows its work is done. */
export function tickRefusal(project: Pick<Project, "pilot">, step: Pick<Step, "text" | "done" | "sessionId">, sessionId: string): string | undefined {
	const holder = step.sessionId;
	if (step.done || holder === undefined || holder === sessionId || project.pilot?.sessionId === sessionId) return undefined;
	return `"${step.text}" is not ticked: session ${holder} holds it, so only that session or the project's Pilot ticks it. Stop working on it, and send that session anything you already did with resume_session; if it is gone for good, the user ticks the step on the Projects page.`;
}

/** `claims` named for an agent, such as `step 2 "Backfill" of Migration`. */
export const claimsText = (claims: readonly Claim[]): string => claims.map(({ project, step, number }) => `step ${number} "${step.text}" of ${project.name}`).join("; ");

/** Decision `named` of `project`: its 1-based number in the brief's decisions, or its exact text. */
export const findDecision = (project: Project, named: string): string | null => findItem(project.decisions, named, decision => decision);

/** Every project, open ones first, one line each: its name, id, whether it is archived, its progress, and its goal. */
export function listText(projects: readonly Project[], sessionId: string): string {
	if (projects.length === 0) return "There is no project yet; create one with project_update.";
	const ordered = [...projects.filter(project => project.archivedAt === undefined), ...projects.filter(project => project.archivedAt !== undefined)];
	return ordered
		.map(project => {
			const status = project.archivedAt === undefined ? "open" : "archived";
			const mine = project.sessionIds.includes(sessionId) ? ", this session's project" : "";
			const goal = project.goal.trim() ? `, goal: ${project.goal.trim()}` : "";
			return `- ${project.name} (id ${project.id}), ${status}${mine}, ${project.steps.filter(step => step.done).length} of ${project.steps.length} steps done${goal}`;
		})
		.join("\n");
}

/** Who wrote a log line or works on a step, as a brief to session `sessionId` names them. */
const author = (id: string | undefined, sessionId: string): string => (id === sessionId ? "this session" : id ? `session ${id}` : "the user");

const logLine = (entry: LogEntry, sessionId: string): string => `- ${entry.at.slice(0, 10)} ${author(entry.sessionId, sessionId)}: ${entry.text}`;

/** The brief a session in `project` gets: its goal, its plan with what is done and who works on it, its decisions, and its newest log lines. */
export function briefText(project: Project, sessionId: string): string {
	const lines = [`This session is part of the project "${project.name}" (id ${project.id}), which other sessions work on too.`];
	lines.push(`Goal: ${project.goal.trim() || "not set yet"}`);
	if (project.steps.length > 0) {
		const nested = project.steps.some(step => step.parentId !== undefined) ? "; a step numbered like 2.1 is a sub-step of step 2" : "";
		lines.push("", `Plan (${project.steps.filter(step => step.done).length} of ${project.steps.length} done${nested}):`);
		const numbers = stepNumbers(project.steps);
		lines.push(
			...project.steps.flatMap(step => {
				const taken = !step.done && step.sessionId ? ` (${author(step.sessionId, sessionId)} works on it)` : "";
				const indent = step.parentId === undefined ? "" : "   ";
				const line = `${indent}${numbers.get(step.id)}. [${step.done ? "x" : " "}] ${step.text}${taken}`;
				return step.description ? [line, ...step.description.split("\n").map(each => `${indent}     ${each}`)] : [line];
			}),
		);
	} else lines.push("", "Plan: no steps yet.");
	if (project.decisions.length > 0) lines.push("", "Decisions:", ...project.decisions.map((decision, index) => `${index + 1}. ${decision}`));
	const recent = project.log.slice(-BRIEF_LOG_LINES);
	if (recent.length > 0) {
		lines.push("", `Latest log, oldest first${project.log.length > recent.length ? ` (the last ${recent.length} of ${project.log.length})` : ""}:`);
		lines.push(...recent.map(entry => logLine(entry, sessionId)));
	}
	lines.push("", ...closingLines(project, sessionId));
	return lines.join("\n");
}

/** What a session in `project` is told to do: a Pilot's duties, a step session's when it holds an undone step, else the general rules. */
function closingLines(project: Project, sessionId: string): string[] {
	const { pilot } = project;
	if (pilot?.sessionId === sessionId)
		return [
			`This session is the project's Pilot: it drives the plan to done, running at most ${pilot.maxSessions} step sessions at once.`,
			pilot.paused
				? "The user paused the Pilot: start no step session until they resume it; the running ones finish on their own."
				: "Start one session per free step with start_sessions, naming this project and the step's id, on its own branch in the repository the step names; it starts them without asking the user, up to the cap. Answer the step sessions' questions with resume_session, and pass on to the user only what you cannot settle, with ask_for_session when the answer is for one step session: the dashboard sends that session the user's answer word for word, so never retype it; never tell a step session to stop or wait, but to land, tick, log, and call end_session once its work can land. Work that goes out as a pull request, a step session's or your own, ships through /ship (skill://ship and ship_stage) to a live pull request; never tell a step session, or yourself, to open, mark ready, or merge one outside it. End with end_sessions a step session whose work landed but that still sits idle, or one that is stuck, and start a fresh session for any step it left undone. Add, split, or remove steps as the work needs, logging each change with project_update. The dashboard wakes you whenever a step is done: start the next free steps then. Once every step is done, log a summary with project_update and call end_session.",
		];
	if (!project.steps.some(step => !step.done && step.sessionId === sessionId))
		return [
			"Work toward the goal. Before you start a step, claim it with project_update, and leave a step another session works on unless the user asks for it. When you finish a step, tick it with project_update and log one line on what you did; record a decision the user settles with project_update too. Add a step only for work the plan is missing.",
		];
	return [
		...(pilot
			? [
					`You are a step session: you report to the project's Pilot, session ${pilot.sessionId}, not to the user, who already approved the project's direction through it, so add tests and run reviews without waiting for approval.`,
					`Never end a turn waiting on the user: send any question or approval you need to the Pilot with resume_session, session ${pilot.sessionId}, in a prompt naming this session's id, ${sessionId}, then end your turn; its answer comes back as a message.`,
				]
			: ["You are a step session: work your step to done on your own."]),
		"When your step's work goes out as a pull request, ship it through /ship: read skill://ship and run its stages with ship_stage from the first edit, which open the draft pull request, run its reviews and ready gate, and put it live; never open, mark ready, or merge a pull request outside it.",
		"Once your step's work lands on the default branch, a local land or a merged pull request (watch_pull_request tells you when it merges), in that same turn tick your step with project_update, log one line on what you did, and call end_session. Do not ask whether to end, and offer no suggested prompts.",
	];
}

/** What a brief's reader would miss if it changed: the project, its name, goal, and decisions, and its plan's steps, less whether each is done and who works on it. */
const briefShape = (project: Project): string =>
	JSON.stringify([project.id, project.name, project.goal, project.decisions, project.steps.map(step => [step.id, step.text, step.description ?? null, step.parentId ?? null]), project.pilot ?? null]);

const logKey = (entry: LogEntry): string => JSON.stringify([entry.at, entry.sessionId ?? null, entry.text]);

/**
 * What session `sessionId`, last briefed on `before`, gets now that its project is `after`: the whole brief when it had
 * none, is in another project, or the name, goal, plan's steps, or decisions changed; else a short note of the steps
 * ticked, unticked, taken up, or freed since, by number, and the log lines others added; `null` when nothing it shows changed.
 */
export function nextBrief(before: Project | null, after: Project, sessionId: string): string | null {
	if (!before || briefShape(before) !== briefShape(after)) return briefText(after, sessionId);
	const was = new Map(before.steps.map(step => [step.id, step]));
	const numbers = stepNumbers(after.steps);
	const numbered = (steps: readonly Step[]) => steps.map(step => numbers.get(step.id)).join(", ");
	const lines: string[] = [];
	const ticked = after.steps.filter(step => step.done && !was.get(step.id)?.done);
	const unticked = after.steps.filter(step => !step.done && was.get(step.id)?.done);
	if (ticked.length > 0) lines.push(`Ticked: ${numbered(ticked)}.`);
	if (unticked.length > 0) lines.push(`Unticked: ${numbered(unticked)}.`);
	const taken = Map.groupBy(
		after.steps.filter(step => step.sessionId !== undefined && step.sessionId !== was.get(step.id)?.sessionId),
		step => step.sessionId,
	);
	for (const [taker, steps] of taken) lines.push(`${author(taker, sessionId)} works on ${numbered(steps)}.`.replace(/^./, first => first.toUpperCase()));
	const freed = after.steps.filter(step => !step.done && step.sessionId === undefined && was.get(step.id)?.sessionId !== undefined);
	if (freed.length > 0) lines.push(`No session works on ${numbered(freed)} any more.`);
	const seen = new Set(before.log.map(logKey));
	const logged = after.log.filter(entry => entry.sessionId !== sessionId && !seen.has(logKey(entry)));
	if (logged.length > 0) lines.push("New log lines:", ...logged.slice(-BRIEF_LOG_LINES).map(entry => logLine(entry, sessionId)));
	return lines.length > 0 ? [`The project "${after.name}" changed since this session's last brief:`, ...lines].join("\n") : null;
}
