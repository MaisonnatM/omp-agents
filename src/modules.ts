/**
 * The modules the dashboard is built with, and what a module gives the server: a feature beside the core, such as Sport,
 * which the core reaches only through this list. The page's half is `web/modules.ts`; see docs/architecture/modules.md.
 */
import { BOARD_MODULE } from "./board-module";
import type { BoardTask } from "../templates/omp/agent/extensions/board/log";
import { MEMORY_MODULE } from "./memory-module";
import type { InboxOptions, JsonInboxDir } from "./server/json-inbox";
import type { RouteKit, Routes } from "./server/route-kit";
import type { SessionJoin } from "./server/start";
import { MODULES_OFF_KEY, parseModulesOff } from "./shared/modules-off";
import type { ModelOption } from "./shared/models";
import type { TrustAsk } from "./shared/project-trust";
import type { PagePreferences } from "./shared/preferences";
import { PROJECTS_MODULE } from "./projects-module";
import { SPORT_MODULE } from "./sport-module";

/** A module's state as the server holds it, read from its file at startup and when it takes over the unattended work. */
export interface ModuleFile<Value, Change> {
	readonly value: Value;
	/** Applies `change` and saves; `false` when it changed nothing, and a throw when the state refuses it. */
	apply(change: Change): boolean;
	/** Replaces the whole state and saves, as settings sync does; `false` when it changed nothing. */
	replace(value: Value): boolean;
	/** Whether what `apply` saved reached the disk. */
	flush(): boolean;
	/** Reads the file again, for what the server that ran the unattended work saved since this one read it. */
	reload(): void;
}

/** State a module keeps in a file: every page holds it whole, and changes it through `{ t: "module-change" }`. */
export interface ModuleStore<Value, Change> {
	open(): ModuleFile<Value, Change>;
	/** The change a page sent, or `null` when it is none of this module's. */
	parse(change: unknown): Change | null;
	/** The directory an agent's tool leaves its changes in, which the server drains into the state through `apply`. */
	inbox?(state: () => Value, apply: (change: Change) => boolean, options: InboxOptions): JsonInboxDir<Change>;
	/** What the module does on its own, such as start and wake sessions; it acts only while `core.owner()` says this server runs the unattended work. */
	run?(state: () => Value, apply: (change: Change) => boolean, core: ModuleRunCore): ModuleRun;
}

/** What a module's own work reaches of the core. */
export interface ModuleRunCore {
	/**
	 * Starts a new session in `cwd` on `prompt`, as the page's New session does, on the model, thinking level, and skill
	 * `launch` names, else omp's defaults. `task` is the work's identity, such as `board:<workspace>#<id>`, so a session
	 * already started on it is adopted rather than a second one started. `trust` says the project's agent code refused it.
	 */
	start(cwd: string, prompt: string, launch: { model: ModelOption | null; thinking: string | null; skill: string | null } | undefined, task: string): Promise<{ sessionId: string } | { error: string; trust?: TrustAsk }>;
	/**
	 * Sends `text` to session `sessionId` as a follow-up, resuming it first when it stopped, on the model, thinking level,
	 * and skill `launch` names; `interrupt` first stops a running turn, and queues the user's own waiting messages after
	 * `text`. `resumed` says whether it had stopped.
	 */
	wake(sessionId: string, text: string, launch?: { model: ModelOption | null; thinking: string | null; skill: string | null }, interrupt?: boolean): Promise<{ resumed: boolean }>;
	/** Whether session `sessionId` runs here and is mid-turn or waits on a question, rather than idle or gone. */
	working(sessionId: string): boolean;
	/** Whether session `sessionId` runs here, working or idle, rather than gone. */
	alive(sessionId: string): boolean;
	/**
	 * Ends session `sessionId` as **End session** does, removing the worktree it worked in; nothing when it no longer runs.
	 * With `task`, the session's Board task first takes over its **Start dev server** service as the task's playground.
	 */
	end(sessionId: string, task?: BoardTask): Promise<void>;
	/**
	 * The worktree of `workspace`'s repository on `branch`, made ready for a session: once project trust admits it, with
	 * `.omp/land.json`'s setup run in a worktree it adds. `null` when `workspace` is outside git.
	 */
	checkout(workspace: string, branch: string): Promise<string | null>;
	/**
	 * Lands `branch` of `workspace`'s repository on its target branch with `.omp/land.json`'s checks, once project trust
	 * admits the checkout it lands from; runs no session setup and leaves no worktree behind. `landed` covers a branch its
	 * target already holds; `refused`, a repository with no land config; `failed`, any other result. `text` says it in words.
	 */
	land(workspace: string, branch: string, sessionId: string | undefined): Promise<{ outcome: "landed" | "failed" | "refused"; text: string }>;
	/** Whether `workspace`'s repository has a land config, so the Board can land its branches. */
	landable(workspace: string): boolean;
	/** Whether this server runs the unattended work, the one that may start and wake sessions. */
	owner(): boolean;
	/** Why unattended work waits now, such as memory pressure; `null` when a Board task may start. */
	holdsUnattended(): string | null;
	/** The module's {@link ModuleRun.held} changed, so every page hears it with the module's state. */
	heldChanged(): void;
	now(): number;
}

/** A module's own work while the server runs. */
export interface ModuleRun {
	start(): void;
	stop(): void;
	/** Called after each change to the module's state, and when this server starts to run the unattended work. */
	changed(): void;
	/** Why the module's own work waits to start, such as memory pressure; `null` when none waits. Kept only in memory, never in the module's file. */
	held(): string | null;
	/** The user trusted the agent code in project `root`, so work it refused may start again. */
	trusted?(root: string): void;
}

/** A file a module ships beside the server's code: `source` in a checkout, and in a packaged app the bundle `bundle`. */
export interface ShippedFile {
	source: string;
	bundle: string;
}

export interface ServerModule<Id extends string = string> {
	readonly id: Id;
	readonly store?: ModuleStore<unknown, unknown>;
	/** What every session the dashboard starts joins with, such as the omp extension that gives it the module's tool. */
	readonly join?: SessionJoin;
	/** The module's own `/api/*` routes; `core` is what they read of the core. */
	routes?(kit: RouteKit, core: ModuleCore): Routes;
	/** The files `scripts/build-desktop-artifact.ts` bundles into a packaged app for the module. */
	readonly shipped?: readonly ShippedFile[];
}

/** What a module's routes read of the core. */
export interface ModuleCore {
	/** The workspaces the page shows: those sessions ran in and those Settings › Workspaces added, less the hidden ones. */
	workspaces(): string[];
}

/** A module that keeps state, with the types of its state and of a change to it. */
export type StoredModule<Id extends string, Value, Change> = Omit<ServerModule<Id>, "store"> & {
	readonly store: ModuleStore<Value, Change>;
};

/** Every module, by id: adding one is adding its definition here and its page's to `WEB_MODULES` in `web/modules.ts`. */
export const SERVER_MODULES = { sport: SPORT_MODULE, memory: MEMORY_MODULE, projects: PROJECTS_MODULE, board: BOARD_MODULE };
SERVER_MODULES satisfies { readonly [I in ModuleId]: ServerModule<I> };

type Modules = typeof SERVER_MODULES;
export type ModuleId = keyof Modules;
type StoredModules = { [I in ModuleId as Modules[I] extends { store: object } ? I : never]: Modules[I] };
export type StoredModuleId = keyof StoredModules;
type StoreTypes<Store> = Store extends ModuleStore<infer Value, infer Change> ? { value: Value; change: Change } : never;
/** Each stored module's state, by id. */
export type ModuleValues = { [I in StoredModuleId]: StoreTypes<StoredModules[I]["store"]>["value"] };
/** What a page sends to change each stored module's state, by id. */
export type ModuleChanges = { [I in StoredModuleId]: StoreTypes<StoredModules[I]["store"]>["change"] };
/** Each stored module's open file, by id. */
export type ModuleFiles = { [I in StoredModuleId]: ModuleFile<ModuleValues[I], ModuleChanges[I]> };

/** The stored modules typed by id, so the store a lookup finds takes the change of the module the id names. */
const STORED_MODULES: { readonly [I in StoredModuleId]: Pick<StoredModule<I, ModuleValues[I], ModuleChanges[I]>, "store"> } = SERVER_MODULES;
const STORED_IDS: readonly StoredModuleId[] = Object.values(SERVER_MODULES)
	.filter((module): module is Modules[StoredModuleId] => "store" in module)
	.map(module => module.id);

export const isStoredModuleId = (id: unknown): id is StoredModuleId => STORED_IDS.some(stored => stored === id);

/** Every stored module's file, read once. */
export function openModules(): ModuleFiles {
	return Object.fromEntries(STORED_IDS.map(id => [id, STORED_MODULES[id].store.open()])) as ModuleFiles;
}

/** The change a page sent to stored module `id`, or `null` when that module would not take it. */
export function parseModuleChange<I extends StoredModuleId>(id: I, change: unknown): ModuleChanges[I] | null {
	return STORED_MODULES[id].store.parse(change);
}

/** The inboxes of the modules that take changes from agents; `apply` applies one to module `id`'s state and says whether it reached the disk. */
export function moduleInboxes(files: ModuleFiles, apply: <I extends StoredModuleId>(id: I, change: ModuleChanges[I]) => boolean, options: InboxOptions): JsonInboxDir<unknown>[] {
	const inboxOf = <I extends StoredModuleId>(id: I): JsonInboxDir<unknown> | undefined => STORED_MODULES[id].store.inbox?.(() => files[id].value, change => apply(id, change), options);
	return STORED_IDS.flatMap(id => inboxOf(id) ?? []);
}

/** The own work of the modules that do some, by id; `apply` applies a change to module `id`'s state and says whether it reached the disk. */
export function moduleRuns(files: ModuleFiles, apply: <I extends StoredModuleId>(id: I, change: ModuleChanges[I]) => boolean, core: Omit<ModuleRunCore, "heldChanged">, heldChanged: (id: StoredModuleId) => void): Map<StoredModuleId, ModuleRun> {
	const runOf = <I extends StoredModuleId>(id: I): ModuleRun | undefined => STORED_MODULES[id].store.run?.(() => files[id].value, change => apply(id, change), { ...core, heldChanged: () => heldChanged(id) });
	return new Map(
		STORED_IDS.flatMap(id => {
			const run = runOf(id);
			return run ? [[id, run] as const] : [];
		}),
	);
}

const isModuleId = (id: string): id is ModuleId => Object.hasOwn(SERVER_MODULES, id);

/** What a new session joins with for the modules, less those the user turned off in Settings › Modules, as `preferences` hold it. */
export const moduleJoins = (preferences: PagePreferences | null): SessionJoin[] => {
	const off = parseModulesOff(preferences?.[MODULES_OFF_KEY], isModuleId);
	return Object.values(SERVER_MODULES).flatMap(module => (off.includes(module.id) ? [] : (module.join ?? [])));
};

/** Every module's `/api/*` routes. */
export const moduleRoutes = (kit: RouteKit, core: ModuleCore): Routes => Object.assign({}, ...Object.values(SERVER_MODULES).map(module => module.routes?.(kit, core) ?? {}));

/** The files a packaged app bundles for the modules. */
export const SHIPPED_FILES: readonly ShippedFile[] = Object.values(SERVER_MODULES).flatMap(module => module.shipped ?? []);
