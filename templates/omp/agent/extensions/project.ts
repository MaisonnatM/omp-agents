// Projects: a session in an omp-agents dashboard project gets its brief, the goal, plan, decisions, and newest log
// lines, at its first prompt and again whenever its goal, plan, or decisions changed since, and a short note of the steps
// ticked, taken up, or freed and the new log lines when only those changed; and two tools.
// `project_list` lists every project; `project_update` makes any change the Projects page makes, on any project:
// create, rename, set the goal or the Workspace, archive, restore, delete, edit the plan and the decisions, log, and
// join or leave; and it claims a step for the session, so the other sessions in the project leave it.
// Changes go to the dashboard's project inbox, one file each, which the dashboard server applies and deletes, so it
// stays the only writer of project-list.json and a change left while it is down waits for it.
import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { CONFIG_DIR, inbox, readJson, reply } from "./inbox/client";
import { briefText, findDecision, findProject, findStep, listText, MAX_NAME, MAX_TEXT, nextBrief, noProjectError, type Project, type ProjectChange, projectOfSession, projectsIn, withWaiting } from "./project/brief";

const LIST_FILE = join(CONFIG_DIR, "project-list.json");
const INBOX = inbox<ProjectChange>(join(CONFIG_DIR, "project-inbox"));
const BRIEF_TYPE = "omp-agents.project";
const TOOLS = ["project_list", "project_update"];

// The list as last parsed, with the file's modification time and size then, so a prompt parses it again only once it changed.
let listed: { mtimeMs: number; size: number; projects: Project[] } | null = null;

/** Every project, counting the changes the dashboard has not applied yet. */
function allProjects(): Project[] {
	const stat = statSync(LIST_FILE, { throwIfNoEntry: false });
	if (!stat) listed = null;
	else if (listed?.mtimeMs !== stat.mtimeMs || listed.size !== stat.size) listed = { mtimeMs: stat.mtimeMs, size: stat.size, projects: projectsIn(readJson(LIST_FILE)) };
	return withWaiting(listed?.projects ?? [], INBOX.waiting());
}

/** `text` on one line. */
const oneLine = (text: string | undefined): string => text?.replace(/\s+/g, " ").trim() ?? "";

/** A plan step a call adds, with its sub-steps; a plan nests two levels at most. */
interface PlanStep {
	text: string;
	description?: string;
	steps?: PlanStep[];
}

const NESTING = "A sub-step holds no steps of its own: a plan nests two levels at most.";

/** The changes that add `steps` to `projectId`'s plan in order, under step `parentId` when given, or why they cannot. */
function planChanges(projectId: string, steps: PlanStep[], parentId?: string): ProjectChange[] | string {
	const changes: ProjectChange[] = [];
	for (const step of steps) {
		const text = oneLine(step.text);
		if (!text) return "Every step needs text.";
		const stepId = randomUUID();
		const description = step.description?.trim();
		changes.push({ op: "add-step", projectId, stepId, text, ...(parentId ? { parentId } : {}), ...(description ? { description } : {}) });
		if (!step.steps?.length) continue;
		if (parentId) return NESTING;
		const subSteps = planChanges(projectId, step.steps, stepId);
		if (typeof subSteps === "string") return subSteps;
		changes.push(...subSteps);
	}
	return changes;
}

export default function project(pi: ExtensionAPI) {
	// The project as this session's last brief or note showed it, so a prompt sends only what changed since.
	let briefed: Project | null = null;
	pi.on("session_compact", () => {
		// A compaction may drop the brief, so the next prompt gets it whole again.
		briefed = null;
	});
	// A project's plan is the user's session's to keep, so a subagent's requests leave out these tools' schemas.
	pi.on("session_start", async (_event, ctx) => {
		if (ctx.agent.kind === "sub") await pi.setActiveTools(pi.getActiveTools().filter(name => !TOOLS.includes(name)));
	});
	const z = pi.zod;
	pi.registerTool({
		loadMode: "essential",
		name: "project_list",
		label: "Project list",
		description: "List every omp-agents dashboard project: its name, id, whether it is archived, its progress, and its goal.",
		parameters: z.object({}),
		async execute(_id, _raw, _signal, _onUpdate, ctx) {
			return reply(listText(allProjects(), ctx.sessionManager.getSessionId()));
		},
	});
	const update = z.object({
		action: z
			.enum(["create", "rename", "set_goal", "set_workspace", "archive", "restore", "delete", "add_step", "edit_step", "tick", "untick", "claim", "remove_step", "add_decision", "remove_decision", "log", "join", "leave"])
			.describe("the change to make"),
		projectId: z.string().max(MAX_NAME).optional().describe("the project's id or name, from project_list; defaults to this session's project"),
		name: z.string().max(MAX_NAME).optional().describe("create, rename: the project's name"),
		goal: z.string().max(MAX_TEXT).optional().describe("create, set_goal: the project's goal; empty clears it"),
		workspace: z.string().max(MAX_TEXT).optional().describe("create, set_workspace: the Workspace directory the project belongs to; set_workspace with it empty makes the project belong to every Workspace"),
		step: z.string().max(MAX_TEXT).optional().describe("edit_step, tick, untick, claim, remove_step: the step's number in the brief's plan, such as 2 or 2.1, or its exact text"),
		parent: z.string().max(MAX_TEXT).optional().describe("add_step: the top-level step to add it under as a sub-step, by number or exact text; a plan nests two levels at most"),
		text: z.string().max(MAX_TEXT).optional().describe("add_step, edit_step, add_decision, log: one line, a step's short title; remove_decision: the decision's number in the brief, or its exact text"),
		description: z
			.string()
			.max(MAX_TEXT)
			.optional()
			.describe("add_step, edit_step: the step's description, several lines allowed: what it covers and when it is done, so its text stays a short title; edit_step with it empty clears it"),
		steps: z
			.array(
				z.object({
					text: z.string().max(MAX_TEXT),
					description: z.string().max(MAX_TEXT).optional(),
					steps: z.array(z.object({ text: z.string().max(MAX_TEXT), description: z.string().max(MAX_TEXT).optional() }).strict()).optional(),
				}),
			)
			.optional()
			.describe("create, add_step: plan steps to add in order in one call, each with optional sub-steps, which hold none of their own; add_step takes them instead of text, and under parent they hold no sub-steps"),
		join: z.boolean().optional().describe("create: also put this session in the new project"),
		sessionId: z.string().max(MAX_NAME).optional().describe("join, leave: the session to move; defaults to this session"),
	});
	pi.registerTool({
		loadMode: "essential",
		name: "project_update",
		label: "Project update",
		description: [
			"Change any omp-agents dashboard project, as its page does; a session is in one project at most, so join leaves any other.",
			"Before you start a step of your project's plan, claim it, so the other sessions leave it to you; when you finish it, tick it and log one line on what you did.",
			"Record a decision the user settles for this project's plan with add_decision; a hard-to-reverse product decision also gets a record in docs/decisions through the decision-records skill. Add a step only for work the plan is missing.",
		].join(" "),
		parameters: update,
		async execute(_id, raw, _signal, _onUpdate, ctx) {
			const parsed = update.safeParse(raw);
			if (!parsed.success) return reply("Invalid project_update input.", true);
			const input = parsed.data;
			const { action } = input;
			const sessionId = ctx.sessionManager.getSessionId();
			const line = oneLine(input.text);
			if (action === "create") {
				const name = oneLine(input.name);
				if (!name) return reply("create needs a name.", true);
				const id = randomUUID();
				const plan = planChanges(id, input.steps ?? []);
				if (typeof plan === "string") return reply(plan, true);
				const workspace = input.workspace?.trim() ? resolve(ctx.cwd, input.workspace.trim()) : undefined;
				INBOX.leave({ op: "create", id, name, goal: input.goal?.trim() ?? "", at: new Date().toISOString(), ...(workspace ? { workspace } : {}) });
				for (const change of plan) INBOX.leave(change);
				if (input.join) INBOX.leave({ op: "join", projectId: id, sessionId });
				return reply(`Created the project ${name} (id ${id})${plan.length ? ` with ${plan.length} plan steps` : ""}${input.join ? ", and this session joined it" : ""}.`);
			}
			if (action === "leave") {
				INBOX.leave({ op: "leave", sessionId: input.sessionId ?? sessionId });
				return reply(`${input.sessionId ? `Session ${input.sessionId}` : "This session"} left its project.`);
			}
			const projects = allProjects();
			const current = input.projectId ? null : projectOfSession(projects, sessionId);
			const found = input.projectId ? findProject(projects, input.projectId) : current ? { project: current } : { error: noProjectError(projects) };
			if ("error" in found) return reply(found.error, true);
			const { project: target } = found;
			const projectId = target.id;
			switch (action) {
				case "rename": {
					const name = oneLine(input.name);
					if (!name) return reply("rename needs a name.", true);
					INBOX.leave({ op: "rename", projectId, name });
					return reply(`Renamed ${target.name} to ${name}.`);
				}
				case "set_goal": {
					if (input.goal === undefined) return reply("set_goal needs a goal.", true);
					INBOX.leave({ op: "set-goal", projectId, goal: input.goal.trim() });
					return reply(`Set the goal of ${target.name}.`);
				}
				case "set_workspace": {
					if (input.workspace === undefined) return reply("set_workspace needs a workspace, or an empty one to clear it.", true);
					const workspace = input.workspace.trim() ? resolve(ctx.cwd, input.workspace.trim()) : null;
					INBOX.leave({ op: "set-workspace", projectId, workspace });
					return reply(workspace ? `${target.name} now belongs to the Workspace ${workspace}.` : `${target.name} now belongs to every Workspace.`);
				}
				case "archive":
					INBOX.leave({ op: "archive", projectId, at: new Date().toISOString() });
					return reply(`Archived ${target.name}.`);
				case "restore":
					INBOX.leave({ op: "restore", projectId });
					return reply(`Restored ${target.name}.`);
				case "delete":
					INBOX.leave({ op: "delete", projectId });
					return reply(`Deleted ${target.name}, with its plan, decisions, and log.`);
				case "add_step": {
					const parent = input.parent ? findStep(target, input.parent) : undefined;
					if (parent === null) return reply(`No step "${input.parent}" in the plan of ${target.name}.`, true);
					if (parent?.parentId !== undefined) return reply(`"${parent.text}" is a sub-step, which holds no steps of its own: a plan nests two levels at most.`, true);
					const under = parent ? ` under "${parent.text}"` : "";
					if (input.steps !== undefined) {
						const plan = planChanges(projectId, input.steps, parent?.id);
						if (typeof plan === "string") return reply(plan, true);
						if (plan.length === 0) return reply("add_step needs text or a non-empty steps.", true);
						for (const change of plan) INBOX.leave(change);
						return reply(`Added ${plan.length} steps to ${target.name}${under}.`);
					}
					if (!line) return reply("add_step needs text.", true);
					const description = input.description?.trim();
					INBOX.leave({ op: "add-step", projectId, stepId: randomUUID(), text: line, ...(parent ? { parentId: parent.id } : {}), ...(description ? { description } : {}) });
					return reply(`Added the step "${line}" to ${target.name}${under}.`);
				}
				case "claim": {
					if (!input.step) return reply("claim needs the step's number or text.", true);
					const step = findStep(target, input.step);
					if (!step) return reply(`No step "${input.step}" in the plan of ${target.name}.`, true);
					if (step.done) return reply(`"${step.text}" is done already.`, true);
					// A step comes with its sub-steps left to do, as the Projects page hands a step to a session it starts.
					const steps = [step, ...target.steps.filter(each => each.parentId === step.id && !each.done)];
					const taken = steps.find(each => each.sessionId !== undefined && each.sessionId !== sessionId);
					if (taken) return reply(`Session ${taken.sessionId} works on "${taken.text}" already. Pick a step no session works on, and work on this one only when the user asks you to.`, true);
					INBOX.leave({ op: "claim-steps", projectId, stepIds: steps.map(each => each.id), sessionId });
					return reply(`Claimed "${step.text}"${steps.length > 1 ? ` with its ${steps.length - 1} sub-steps left to do` : ""}; the other sessions in ${target.name} now see that this session works on it.`);
				}
				case "edit_step":
				case "tick":
				case "untick":
				case "remove_step": {
					if (!input.step) return reply(`${action} needs the step's number or text.`, true);
					const step = findStep(target, input.step);
					if (!step) return reply(`No step "${input.step}" in the plan of ${target.name}.`, true);
					if (action === "remove_step") {
						INBOX.leave({ op: "remove-step", projectId, stepId: step.id });
						return reply(`Removed the step "${step.text}" from ${target.name}.`);
					}
					if (action === "edit_step") {
						if (!line && input.description === undefined) return reply("edit_step needs text, a description, or both.", true);
						if (line) INBOX.leave({ op: "edit-step", projectId, stepId: step.id, text: line });
						if (input.description !== undefined) INBOX.leave({ op: "set-step-description", projectId, stepId: step.id, description: input.description.trim() });
						return reply(`Changed the step "${step.text}"${line ? ` to "${line}"` : ""}${input.description === undefined ? "" : input.description.trim() ? " and its description" : " and cleared its description"}.`);
					}
					INBOX.leave({ op: "set-step", projectId, stepId: step.id, done: action === "tick" });
					return reply(`${action === "tick" ? "Ticked" : "Unticked"} "${step.text}".`);
				}
				case "add_decision": {
					if (!line) return reply("add_decision needs text.", true);
					INBOX.leave({ op: "add-decision", projectId, text: line });
					return reply(`Recorded the decision in ${target.name}.`);
				}
				case "remove_decision": {
					if (!line) return reply("remove_decision needs the decision's number or text.", true);
					const decision = findDecision(target, line);
					if (decision === null) return reply(`No decision "${line}" in ${target.name}.`, true);
					INBOX.leave({ op: "remove-decision", projectId, text: decision });
					return reply(`Removed the decision "${decision}" from ${target.name}.`);
				}
				case "log": {
					if (!line) return reply("log needs text.", true);
					INBOX.leave({ op: "log", projectId, at: new Date().toISOString(), sessionId, text: line });
					return reply(`Logged to ${target.name}.`);
				}
				case "join": {
					const who = input.sessionId ?? sessionId;
					INBOX.leave({ op: "join", projectId, sessionId: who });
					if (who !== sessionId) return reply(`Put session ${who} in ${target.name}.`);
					briefed = target;
					return reply(`Joined ${target.name}.\n\n${briefText(target, sessionId)}`);
				}
			}
		},
	});
	pi.on("before_agent_start", (event, ctx) => {
		if (event.reason === "revive" || ctx.agent.kind === "sub" || ctx.mode === "print" || ctx.mode === "json") return;
		const sessionId = ctx.sessionManager.getSessionId();
		const current = projectOfSession(allProjects(), sessionId);
		const content = current && nextBrief(briefed, current, sessionId);
		briefed = current;
		if (!content) return;
		return { message: { customType: BRIEF_TYPE, content, display: false } };
	});
}
