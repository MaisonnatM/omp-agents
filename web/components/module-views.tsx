/**
 * Each module's page and its list in the sidebar's page column, beside its definition in `WEB_MODULES` (`web/modules.ts`),
 * which this file keeps apart because the components import the hubs that read that list.
 */
import type { ComponentType } from "react";
import type { ModuleChanges, ModuleValues, StoredModuleId } from "../../src/modules";
import type { ModulePage, ModuleRoutes, ModuleStates, WebModuleId } from "../modules";
import type { SectionTarget } from "../section";
import { useDashboardActions } from "./dashboard-context";
import { CalendarPage } from "./calendar/page";
import { LearningNav } from "./learning/nav";
import { LearningPage } from "./learning/page";
import { MemoryPage } from "./memory/page";
import { ProjectsPage } from "./projects/page";
import { SportNav } from "./sport/nav";
import { SportPage } from "./sport/page";
import type { KnownSessions } from "../labels";
import type { RosterHost } from "../../src/shared/sessions";
import type { Workspace } from "../../src/shared/workspaces";
import type { Routine } from "../../src/routines";
import type { ScheduledSend } from "../../src/shared/scheduled";

/** The core's data a module's page reads but does not own. */
export interface CoreData {
	/** Every live and past session, in any workspace, which a project's page names and links. */
	sessions: KnownSessions;
	/** The paired machines' live sessions, which a machine's project's page names. */
	remoteHosts: readonly RosterHost[];
	/** The Workspaces, as the sidebar's picker lists them, which a project's Workspace picker offers. */
	workspaces: readonly Workspace[];
	/** Every routine, with its runs, which the calendar lays out by day. */
	routines: readonly Routine[];
	/** The messages, starts, and continues that wait for their time, which the calendar lays out by day. */
	scheduled: readonly ScheduledSend[];
}

/** A module's list in the page column: the route its page shows, and the page section a link there last chose, which `onSection` sets. */
interface NavBaseProps<Route> {
	route: Route;
	section: SectionTarget | null;
	onSection: (section: SectionTarget) => void;
}

/** A stored module's list also reads its state, `null` until the server first sends it. */
type NavProps<I extends WebModuleId> = NavBaseProps<ModuleRoutes[I]> & (I extends StoredModuleId ? { state: ModuleValues[I] | null } : unknown);

/** A stored module's page: its state, `null` until the server first sends it, which `onChange` changes; `disabled` while the socket is down. */
interface StoredPageProps<Value, Change> {
	state: Value | null;
	disabled: boolean;
	onChange: (change: Change) => Promise<void>;
}

type PageProps<I extends WebModuleId> = { route: ModuleRoutes[I]; core: CoreData } & (I extends StoredModuleId ? StoredPageProps<ModuleValues[I], ModuleChanges[I]> : unknown);

interface ModuleViews<I extends WebModuleId> {
	Page: ComponentType<PageProps<I>>;
	/** The module's list in the page column, for the route its page shows; none for a module whose page `listsItself`. */
	Nav?: ComponentType<NavProps<I>>;
}

const MODULE_VIEWS: { readonly [I in WebModuleId]: ModuleViews<I> } = {
	memory: { Page: MemoryPage },
	sport: { Page: SportPage, Nav: SportNav },
	learning: { Page: LearningPage, Nav: LearningNav },
	projects: { Page: ProjectsPage },
	calendar: { Page: CalendarPage },
};

/** Any module's page as {@link ModulePageView} draws it: a stored module's gets its state, any other's none. */
type AnyPageProps = { route: ModulePage; core: CoreData } & Partial<StoredPageProps<ModuleValues[StoredModuleId], ModuleChanges[StoredModuleId]>>;

/** Module `page.kind`'s page, given the stored modules' states and the core's data. */
export function ModulePageView({ page, states, disabled, core }: { page: ModulePage; states: ModuleStates; disabled: boolean; core: CoreData }) {
	const { changeModule } = useDashboardActions();
	const Page = MODULE_VIEWS[page.kind].Page as ComponentType<AnyPageProps>;
	const stored = page.kind in states ? { state: states[page.kind as StoredModuleId], disabled, onChange: (change: ModuleChanges[StoredModuleId]) => changeModule(page.kind as StoredModuleId, change) } : {};
	return <Page route={page} core={core} {...stored} />;
}

/** Module `page.kind`'s list in the page column, if it has one, given the stored modules' states. */
export function ModuleNavView({ page, states, section, onSection }: { page: ModulePage; states: ModuleStates } & Omit<NavBaseProps<unknown>, "route">) {
	const { Nav } = MODULE_VIEWS[page.kind] as unknown as { Nav?: ComponentType<NavBaseProps<ModulePage> & { state?: ModuleValues[StoredModuleId] | null }> };
	if (!Nav) return null;
	const stored = page.kind in states ? { state: states[page.kind as StoredModuleId] } : {};
	return <Nav route={page} section={section} onSection={onSection} {...stored} />;
}
