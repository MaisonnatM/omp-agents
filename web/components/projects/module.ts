/** The Projects module's page half, which `WEB_MODULES` in `web/modules.ts` lists; its components are in this folder.. */
import { IconFlag1 } from "central-icons";
import { applyProjectChange, type ProjectChange, type ProjectList } from "../../../src/shared/projects";
import { decodeSegment } from "../../hash-segment";
import type { StoredPageModule } from "../../modules";

/** The Projects page: project `open`, which opens its conversation, or with none a place to make one. */
export interface ProjectsRoute {
	open: string | null;
	/** The id of the paired machine that project `open` is on; absent for this computer's own. */
	machine?: string;
}

export type ProjectsControlId =
	| "projects.new"
	| "projects.open"
	| "projects.name"
	| "projects.goal"
	| "projects.step.toggle"
	| "projects.step.add"
	| "projects.step.edit"
	| "projects.step.describe"
	| "projects.step.remove"
	| "projects.step.add-sub"
	| "projects.step.select"
	| "projects.step.start"
	| "projects.pilot.start"
	| "projects.pilot.make"
	| "projects.pilot.pause"
	| "projects.pilot.sessions"
	| "projects.notify-when-done"
	| "projects.decision.add"
	| "projects.decision.remove"
	| "projects.log.add"
	| "projects.session.open"
	| "projects.session.new"
	| "projects.archive"
	| "projects.delete"
	| "projects.workspace"
	| "projects.tab"
	| "projects.tab.plan"
	| "projects.tab.sessions"
	| "projects.tab.decisions"
	| "projects.tab.activity";

type ProjectsShortcutId = "projectsNext" | "projectsPrevious" | "projectsNew" | "projectsTickStep" | "projectsStartSession";

export const PROJECTS_PAGE: StoredPageModule<"projects", ProjectsRoute, ProjectList, ProjectChange, ProjectsShortcutId, ProjectsControlId> = {
	id: "projects",
	tab: { label: "Projects", icon: IconFlag1, place: 80 },
	about: "Efforts that span sessions and workspaces, each with a goal, a plan, decisions, and a log every session in it gets at its start.",
	offNote: "While Projects is off, the sidebar no longer groups sessions by project; sessions already in one still get its brief.",
	listsItself: true,
	home: { open: null },
	/** `#projects` offers to make a project, `#projects/<id>` opens that project's conversation, and `#projects/<id>?machine=<machine id>` shows a paired machine's project. */
	address: {
		parse(rest, query) {
			const open = rest ? decodeSegment(rest) : null;
			const machine = query.get("machine");
			return open !== null && machine ? { open, machine } : { open };
		},
		rest: route => (route.open === null ? null : encodeURIComponent(route.open)),
		query: ({ machine }) => (machine === undefined ? null : new URLSearchParams({ machine }).toString()),
	},
	title: () => "Projects",
	views: [
		{ key: "projects", label: "Projects" },
		{ key: "projects/item", label: "A project" },
	],
	view: route => (route.open === null ? "projects" : "projects/item"),
	shortcuts: {
		category: "Projects",
		goTo: { label: "Go to your projects", command: "Go to projects", keys: [{ goTo: "p" }] },
		rows: [
			{
				id: "projectsNext",
				label: "Project tab: focus the next step of the plan",
				keys: [
					{ chord: { key: "ArrowDown" }, scope: "outside-fields" },
					{ chord: { key: "j" }, scope: "outside-fields" },
				],
			},
			{
				id: "projectsPrevious",
				label: "Project tab: focus the previous step of the plan",
				keys: [
					{ chord: { key: "ArrowUp" }, scope: "outside-fields" },
					{ chord: { key: "k" }, scope: "outside-fields" },
				],
			},
			{ id: "projectsNew", label: "Projects: make a new project", command: "New project", keys: [] },
			{ id: "projectsTickStep", label: "Project tab: tick or untick the focused step, else mark Up next done", command: "Mark step done", keys: [{ chord: { key: "x" }, scope: "outside-fields" }] },
			{
				id: "projectsStartSession",
				label: "Project tab: start a session on the focused step, else on Up next",
				command: "Start session on step",
				keys: [{ chord: { key: "Enter", mod: true }, scope: "anywhere" }],
			},
		],
	},
	controls: [
		{ id: "projects.new", label: "Projects New project button or workspace menu item", area: "Projects" },
		{ id: "projects.open", label: "Projects sidebar folder", area: "Projects" },
		{ id: "projects.tab", label: "Session details Project tab", area: "Projects" },
		{ id: "projects.tab.plan", label: "Project tab Plan sub-tab", area: "Projects" },
		{ id: "projects.tab.sessions", label: "Project tab Sessions sub-tab", area: "Projects" },
		{ id: "projects.tab.decisions", label: "Project tab Decisions sub-tab", area: "Projects" },
		{ id: "projects.tab.activity", label: "Project tab Activity sub-tab", area: "Projects" },
		{ id: "projects.name", label: "Project name field", area: "Projects" },
		{ id: "projects.goal", label: "Project goal field", area: "Projects" },
		{ id: "projects.step.toggle", label: "Project step checkbox", area: "Projects" },
		{ id: "projects.step.add", label: "Project Add step field", area: "Projects" },
		{ id: "projects.step.edit", label: "Project step text", area: "Projects" },
		{ id: "projects.step.describe", label: "Project step description", area: "Projects" },
		{ id: "projects.step.remove", label: "Project step Remove button", area: "Projects" },
		{ id: "projects.step.add-sub", label: "Project step Add a sub-step button", area: "Projects" },
		{ id: "projects.step.select", label: "Project plan Select button, or a step's box or text while selecting", area: "Projects" },
		{ id: "projects.step.start", label: "Project plan Start session button, or a step's play button", area: "Projects" },
		{ id: "projects.pilot.start", label: "Project Start Pilot button", area: "Projects" },
		{ id: "projects.pilot.make", label: "Project session Make Pilot button", area: "Projects" },
		{ id: "projects.pilot.pause", label: "Project Stop Pilot and Resume Pilot button", area: "Projects" },
		{ id: "projects.pilot.sessions", label: "Project Pilot Sessions at once field", area: "Projects" },
		{ id: "projects.notify-when-done", label: "Project Notify when done button", area: "Projects" },
		{ id: "projects.decision.add", label: "Project Add decision field", area: "Projects" },
		{ id: "projects.decision.remove", label: "Project decision Remove button", area: "Projects" },
		{ id: "projects.log.add", label: "Project Add log line field", area: "Projects" },
		{ id: "projects.session.open", label: "Project session row", area: "Projects" },
		{ id: "projects.session.new", label: "Project New session button", area: "Projects" },
		{ id: "projects.archive", label: "Project Archive and Restore button", area: "Projects" },
		{ id: "projects.delete", label: "Project Delete button", area: "Projects" },
		{ id: "projects.workspace", label: "Project Workspace picker", area: "Projects" },
	],
	store: {
		apply(list, change) {
			const applied = applyProjectChange(list, change);
			return "ok" in applied ? applied.ok : null;
		},
	},
};
