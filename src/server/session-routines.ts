/**
 * The `save_routine` and `delete_routine` tools a dashboard session gets, which add, change, and delete the routines of
 * the Workspace the session works in, as its Routines tab would. A routine of another
 * Workspace is out of reach, and a new one gets the session's Workspace. A routine run's session works only on routines
 * that expire: each it adds lives 1 to {@link MAX_RUN_ROUTINE_DAYS} days, and a Workspace holds at most
 * {@link MAX_EXPIRING_ROUTINES} of them at once.
 */
import { randomUUID } from "node:crypto";
import { isSafeInteger } from "../json";
import type { RpcHostTool } from "../omp/module-types/rpc";
import { PLAIN_LAUNCH } from "../omp/rpc";
import { hookTokenOf, MAX_PROMPT_LENGTH, newHookToken, parseRoutineSpec, type Routine, type RoutineChange, TRIGGER_KINDS } from "../routines";
import type { RosterHost } from "../shared/sessions";
import type { SessionJoin } from "./start";

export const SAVE_ROUTINE_TOOL = "save_routine";
export const DELETE_ROUTINE_TOOL = "delete_routine";

/** The most days a routine a routine run's session saves lives from now. */
export const MAX_RUN_ROUTINE_DAYS = 14;
/** The routines that have not expired yet a Workspace holds at once, past which a routine run's session adds none. */
export const MAX_EXPIRING_ROUTINES = 3;
const DAY_MS = 86_400_000;

/** The Workspace a session works in, and whether a routine's run started the session. */
interface Caller {
	workspace: string;
	fromRun: boolean;
}

export interface SessionRoutinesDeps {
	/** The live sessions' roster rows, which give the caller's directory. */
	hosts(): RosterHost[];
	/** The Workspace directory `cwd` belongs to: its repository's main checkout, or `cwd` outside git. */
	workspaceOf(cwd: string): Promise<string>;
	routines(): readonly Routine[];
	/** Saves `change` to the routines and tells every page. */
	apply(change: Exclude<RoutineChange, { op: "run-now" }>): void;
	now(): number;
}

export class SessionRoutines {
	readonly #deps: SessionRoutinesDeps;

	constructor(deps: SessionRoutinesDeps) {
		this.#deps = deps;
	}

	/** How session `instanceId` joins the server: with its own routine tools. */
	join(instanceId: string): SessionJoin {
		return { rpc: { ...PLAIN_LAUNCH, tools: [this.#saveTool(instanceId), this.#deleteTool(instanceId)] }, attach() {} };
	}

	/** The Workspace of session `caller`'s directory, and whether a routine's run started it; throws while the session is not listed. */
	async #caller(caller: string): Promise<Caller> {
		const host = this.#deps.hosts().find(row => row.instanceId === caller);
		if (!host) throw new Error("This session is not listed yet; try again in a moment.");
		const fromRun = this.#deps.routines().some(routine => routine.runs.some(({ outcome }) => (outcome.kind === "started" || outcome.kind === "command") && outcome.sessionId === host.sessionId));
		return { workspace: await this.#deps.workspaceOf(host.cwd), fromRun };
	}

	/** Throws `rule`, listing `workspace`'s routines. */
	#refuse(rule: string, workspace: string): never {
		throw new Error(`${rule}\n${this.#listed(workspace)}`);
	}

	/** Refuses a routine run's session a save of `stored`, `null` for a new routine, that would live `days` from now, `null` to keep its expiry. */
	#checkRunSave(workspace: string, stored: Routine | null, days: number | null, now: number): void {
		if (stored === null && days === null) this.#refuse(`A routine run's session adds only routines that expire: pass \`expires_in_days\` from 1 to ${MAX_RUN_ROUTINE_DAYS}.`, workspace);
		if (days !== null && days > MAX_RUN_ROUTINE_DAYS) this.#refuse(`A routine run's session saves routines that expire within ${MAX_RUN_ROUTINE_DAYS} days: pass \`expires_in_days\` from 1 to ${MAX_RUN_ROUTINE_DAYS}.`, workspace);
		if (stored !== null && stored.expiresAt === null) this.#refuse("A routine run's session changes only routines that expire, and this one stays until the user deletes it.", workspace);
		const live = this.#deps.routines().filter(routine => routine.workspace === workspace && routine.expiresAt !== null && routine.expiresAt > now);
		if (stored === null && live.length >= MAX_EXPIRING_ROUTINES) this.#refuse(`This Workspace already has ${MAX_EXPIRING_ROUTINES} routines that expire: delete one, or wait for one to expire, before you add another.`, workspace);
	}

	/** The routines of `workspace`, one line each with its id and name, as every result and refusal lists them. */
	#listed(workspace: string): string {
		const own = this.#deps.routines().filter(routine => routine.workspace === workspace);
		if (own.length === 0) return `${workspace} has no routines.`;
		return [`The routines of ${workspace}:`, ...own.map(routine => `- ${routine.id}: ${routine.name}${routine.enabled ? "" : " (disabled)"}${expiryWords(routine)}`)].join("\n");
	}

	/** Routine `id` of `workspace`; throws, listing that Workspace's routines, when none of them has that id. */
	#own(id: unknown, workspace: string): Routine {
		const routine = this.#deps.routines().find(candidate => candidate.id === id && candidate.workspace === workspace);
		if (!routine) throw new Error(`No routine of this Workspace has the id ${String(id)}.\n${this.#listed(workspace)}`);
		return routine;
	}

	#saveTool(caller: string): RpcHostTool {
		return {
			name: SAVE_ROUTINE_TOOL,
			label: "Save routine",
			description: [
				"Add a routine to the Workspace this session works in, or change one of its routines, as the user would on that Workspace's Routines tab.",
				"On its schedules, or when its triggers see something happen, a run starts a new session in the Workspace with the routine's prompt.",
				"A command routine runs its shell command in the Workspace first and starts a session with its prompt and the command's report, as its `post` rule allows: always, only failures, or only when the output changed.",
				"Each result, and each refusal of an unknown `id`, lists the Workspace's routines by id and name; to list them without changing anything, call `delete_routine` with an empty `id`. Pass null as `id` to add one.",
				"In a session the user started, save only what they asked for; a new routine is disabled unless they asked to turn it on.",
				`In a routine run's session, a new routine needs \`expires_in_days\` from 1 to ${MAX_RUN_ROUTINE_DAYS} and may be saved enabled; the Workspace holds at most ${MAX_EXPIRING_ROUTINES} routines that expire, and such a session changes or deletes only routines that expire.`,
			].join(" "),
			parameters: {
				type: "object",
				properties: {
					id: { type: ["string", "null"], description: "The id of the routine to change; null to add a routine." },
					name: { type: "string" },
					enabled: { type: "boolean" },
					schedules: {
						type: "array",
						description: 'Each `{"kind":"every","minutes":n}`, or `{"kind":"weekly","days":[0-6, Sunday is 0; all seven for daily],"time":{"hour":h,"minute":m}}`, in local time.',
						items: { type: "object" },
					},
					triggers: { type: "array", description: `Each \`{"kind":k}\`, k one of ${TRIGGER_KINDS.map(kind => `"${kind}"`).join(", ")}: a Slack message that waits on the user, a pull request of the Workspace whose status changes, or a POST to the routine's webhook address on this computer, which the routine's editor on the Routines tab shows. A routine has at least one schedule or trigger.`, items: { type: "object" } },
					task: {
						type: "object",
						description: `\`{"kind":"prompt","prompt":text}\`, or \`{"kind":"command","command":sh,"post":"failures"|"changes" (omit to post every run),"prompt":text (optional)}\`. A prompt is at most ${MAX_PROMPT_LENGTH} characters.`,
					},
					launch: { type: ["object", "null"], description: 'null for omp\'s defaults, or `{"model":{"provider":p,"id":m} or null,"thinking":level or null,"skill":name or null}` for the sessions its runs start.' },
					expires_in_days: {
						type: ["integer", "null"],
						description: `Days from now until the dashboard deletes the routine. Left out or null, a new routine stays and a changed one keeps its expiry. A routine run's session passes 1 to ${MAX_RUN_ROUTINE_DAYS} for a new routine.`,
					},
				},
				required: ["id", "name", "enabled", "schedules", "triggers", "task", "launch"],
				additionalProperties: false,
			},
			loadMode: "essential",
			execute: async args => {
				const { workspace, fromRun } = await this.#caller(caller);
				const stored = args.id === null || args.id === undefined ? null : this.#own(args.id, workspace);
				const days = args.expires_in_days ?? null;
				if (days !== null && !(isSafeInteger(days) && days >= 1)) this.#refuse("`expires_in_days` is a whole number of days, 1 or more, or null.", workspace);
				const now = this.#deps.now();
				if (fromRun) this.#checkRunSave(workspace, stored, days, now);
				const id = stored?.id ?? randomUUID();
				const triggers = Array.isArray(args.triggers) ? args.triggers.map(trigger => withHookToken(trigger, stored)) : args.triggers;
				const expiresAt = days === null ? (stored?.expiresAt ?? null) : now + days * DAY_MS;
				const parsed = parseRoutineSpec({ ...args, id, workspace, triggers, launch: args.launch ?? undefined, expiresAt });
				if (!parsed) throw new Error("The routine is not valid: check every field against this tool's description.");
				this.#deps.apply({ op: "save", routine: parsed.ok });
				return `Saved routine "${parsed.ok.name}" (id ${id}) in ${workspace}, ${parsed.ok.enabled ? "enabled" : "disabled"}${expiryWords(parsed.ok)}.\n${this.#listed(workspace)}`;
			},
		};
	}

	#deleteTool(caller: string): RpcHostTool {
		return {
			name: DELETE_ROUTINE_TOOL,
			label: "Delete routine",
			description: "Delete a routine of the Workspace this session works in, by its `id`. The result, and the refusal of an unknown `id`, lists the Workspace's routines by id and name, so an empty `id` lists them and deletes nothing. In a session the user started, delete only a routine they asked you to delete; a routine run's session deletes only routines that expire.",
			parameters: {
				type: "object",
				properties: { id: { type: "string", description: "The id of the routine to delete." } },
				required: ["id"],
				additionalProperties: false,
			},
			loadMode: "essential",
			execute: async ({ id }) => {
				const { workspace, fromRun } = await this.#caller(caller);
				if (id === "" || id === undefined || id === null) return this.#listed(workspace);
				const routine = this.#own(id, workspace);
				if (fromRun && routine.expiresAt === null) this.#refuse("A routine run's session deletes only routines that expire, and this one stays until the user deletes it.", workspace);
				this.#deps.apply({ op: "remove", id: routine.id });
				return `Deleted routine "${routine.name}".\n${this.#listed(workspace)}`;
			},
		};
	}
}

/** `, expires 2026-12-30` for a routine that expires, its UTC day; empty for one that stays. */
const expiryWords = ({ expiresAt }: Pick<Routine, "expiresAt">): string => (expiresAt === null ? "" : `, expires ${new Date(expiresAt).toISOString().slice(0, 10)}`);

/** `trigger` with its token when it is a webhook: the one `stored` keeps, else a new one, so an agent never picks a webhook's secret. */
function withHookToken(trigger: unknown, stored: Routine | null): unknown {
	if (typeof trigger !== "object" || trigger === null || !("kind" in trigger) || trigger.kind !== "webhook") return trigger;
	return { kind: "webhook", token: (stored && hookTokenOf(stored)) ?? newHookToken() };
}
