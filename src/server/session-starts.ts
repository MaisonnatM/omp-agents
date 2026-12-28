/**
 * The `start_sessions` tool a dashboard session gets, which proposes new sessions, such as one per plan step that can
 * run alongside the others, asks the user in the caller's session which to start, and starts only those. A project's
 * Pilot session, while not paused, starts its own project's step sessions without asking, up to its cap. A session may
 * start on a paired machine instead, always after the user ticks it.
 */
import { randomUUID } from "node:crypto";
import { errorText } from "../json";
import type { RpcHostTool } from "../omp/module-types/rpc";
import { PLAIN_LAUNCH } from "../omp/rpc";
import { type MachineView, machineRefusal } from "../shared/machines";
import { type ProjectList, pilotedBy, pilotRoom } from "../shared/projects";
import { type NewSessionRequest, newSessionRequest, type StartResult, type UserAnswer, type UserRequest } from "../shared/sessions";
import type { RemoteStart } from "./machine-relay";
import type { SessionJoin } from "./start";

export const START_SESSIONS_TOOL = "start_sessions";
/** The most sessions one call proposes. */
export const MAX_STARTS = 6;

/** A paired machine as a proposal is placed on it. */
type PairedMachine = Pick<MachineView, "id" | "name" | "state" | "workspaces">;

export interface SessionStartsDeps {
	/** The live session `instanceId` the dashboard started, which can show the dashboard's own questions. */
	session(instanceId: string): { sessionId: string; ask(request: UserRequest, signal: AbortSignal): Promise<UserAnswer> } | undefined;
	/** Starts `request`'s session, as the page's `start` does. */
	start(request: NewSessionRequest): Promise<StartResult>;
	/** The project list as saved now, which says which session is a project's Pilot. */
	projects(): ProjectList;
	/** The running sessions' ids. */
	running(): ReadonlySet<string>;
	/** The paired machines, and a start on one, relayed as the page's is. */
	machines: {
		list(): PairedMachine[];
		start(request: NewSessionRequest, machineId: string): Promise<RemoteStart>;
	};
}

/** One session a call proposes. */
interface Proposal {
	title: string;
	cwd: string;
	branch: string | null;
	prompt: string;
	projectId: string | null;
	stepIds: string[];
	/** The paired machine it starts on; `null` for this computer. */
	machine: { id: string; name: string } | null;
}

const text = (value: unknown, what: string): string => {
	if (typeof value !== "string" || !value.trim()) throw new Error(`${what} must be a non-empty string.`);
	return value.trim();
};
const textOrNull = (value: unknown, what: string): string | null => (value === null ? null : text(value, what));

/** Where on `machines` a start in `cwd` on the one named `name` goes, or why nothing can start there: it is not paired, not online, or does not list that directory. */
function placeOn(machines: readonly PairedMachine[], name: string, cwd: string): Pick<Proposal, "cwd" | "machine"> {
	const machine = machines.find(each => each.name.toLowerCase() === name.toLowerCase());
	if (!machine) throw new Error(`No paired machine is named "${name}". ${machines.length > 0 ? `Paired: ${machines.map(each => each.name).join(", ")}.` : "None is paired; the user adds one in Settings › Machines."}`);
	const refusal = machineRefusal(machine.name, machine.state);
	if (refusal !== null) throw new Error(`${refusal}, so no session can start there and the user was not asked. Tell the user.`);
	const folder = machine.workspaces.find(each => each.cwd === cwd || each.cwdDisplay === cwd);
	if (!folder) throw new Error(`${machine.name} does not list the directory ${cwd}. It lists: ${machine.workspaces.map(each => each.cwd).join(", ") || "none; the user adds a workspace on that machine first"}.`);
	return { cwd: folder.cwd, machine: { id: machine.id, name: machine.name } };
}

/** The proposals in `value`, each placed on this computer or one of `machines`, or why they are refused. */
function proposalsOf(value: unknown, machines: SessionStartsDeps["machines"]): Proposal[] {
	if (!Array.isArray(value) || value.length === 0 || value.length > MAX_STARTS) throw new Error(`sessions must list 1 to ${MAX_STARTS} sessions.`);
	const proposals = value.map((item: Record<string, unknown>, index): Proposal => {
		const at = `sessions[${index}]`;
		const stepIds = item.stepIds;
		if (!Array.isArray(stepIds) || stepIds.some(id => typeof id !== "string" || !id)) throw new Error(`${at}.stepIds must list step ids, or be empty.`);
		const projectId = textOrNull(item.projectId, `${at}.projectId`);
		if (stepIds.length > 0 && projectId === null) throw new Error(`${at}.stepIds needs its projectId.`);
		const cwd = text(item.cwd, `${at}.cwd`);
		const machine = textOrNull(item.machine ?? null, `${at}.machine`);
		if (machine !== null && projectId !== null) throw new Error(`${at} names a project of this computer, whose sessions run here: leave out its machine, or its projectId and stepIds.`);
		const place = machine === null ? { cwd, machine: null } : placeOn(machines.list(), machine, cwd);
		return { title: text(item.title, `${at}.title`), branch: textOrNull(item.branch, `${at}.branch`), prompt: text(item.prompt, `${at}.prompt`), projectId, stepIds, ...place };
	});
	if (new Set(proposals.map(p => p.title.toLowerCase())).size !== proposals.length) throw new Error("Each session needs its own title.");
	return proposals;
}

/** The question card's row for `proposal`: where it runs and the first line of its prompt. */
const rowOf = (proposal: Proposal) => ({
	label: proposal.title,
	description: `${proposal.machine ? `On ${proposal.machine.name} · ` : ""}${proposal.cwd}${proposal.branch ? ` · ${proposal.branch}` : ""} · ${proposal.prompt.split("\n")[0]!.slice(0, 160)}`,
});

export class SessionStarts {
	readonly #deps: SessionStartsDeps;

	constructor(deps: SessionStartsDeps) {
		this.#deps = deps;
	}

	/** How session `instanceId` joins the server: with its own start tool. */
	join(instanceId: string): SessionJoin {
		return { rpc: { ...PLAIN_LAUNCH, tools: [this.#toolFor(instanceId)] }, attach() {} };
	}

	/** The start tool of session `caller`. */
	#toolFor(caller: string): RpcHostTool {
		return {
			name: START_SESSIONS_TOOL,
			label: "Start sessions",
			description: [
				"Propose new dashboard sessions that run alongside this one, such as one per plan step no other step waits on; the user ticks which to start in a question card, and only those start.",
				"Use it when a plan has two or more independent steps, each big enough to land on its own branch; slices of one change stay subagents.",
				`List 1 to ${MAX_STARTS} sessions, each with its own title, an absolute or ~ \`cwd\`, a \`branch\` to work on (an existing one, else created from the default branch) or null to run in \`cwd\` as it is, and a self-contained \`prompt\`, since the new session sees nothing of this one.`,
				"`projectId` and `stepIds` make it join a project and claim those plan steps; null and [] for none.",
				"`machine` names a paired computer to start it on, such as the user's Windows PC, with `cwd` one of that computer's own workspaces; a name or directory it does not have is refused with those there are.",
				"A project's Pilot session starts its own project's sessions without the card, up to the project's cap, and is told which it left for later.",
				"The answer links each started session; call wait_for_session on those on this computer to act once they finish. Never call it again in a turn where the user started none.",
			].join(" "),
			parameters: {
				type: "object",
				properties: {
					sessions: {
						type: "array",
						minItems: 1,
						maxItems: MAX_STARTS,
						items: {
							type: "object",
							properties: {
								title: { type: "string", description: "A short name for the session, unique in this call." },
								cwd: { type: "string", description: "The directory it starts in, absolute or starting with ~." },
								branch: { type: ["string", "null"], description: "The branch it works on in its own worktree; null runs in cwd as it is." },
								prompt: { type: "string", description: "Its first message, self-contained." },
								projectId: { type: ["string", "null"], description: "The project it joins; null for none." },
								stepIds: { type: "array", items: { type: "string" }, description: "The project's plan steps it claims; [] for none." },
								machine: { type: ["string", "null"], description: "The paired computer it starts on, by its name; null or left out for this computer." },
							},
							required: ["title", "cwd", "branch", "prompt", "projectId", "stepIds"],
							additionalProperties: false,
						},
					},
				},
				required: ["sessions"],
				additionalProperties: false,
			},
			loadMode: "essential",
			execute: async ({ sessions }, { signal }) => {
				const proposals = proposalsOf(sessions, this.#deps.machines);
				const session = this.#deps.session(caller);
				if (!session) throw new Error("Only a session the dashboard runs can start sessions.");
				const piloted = pilotedBy(this.#deps.projects(), session.sessionId);
				if (piloted?.pilot && !piloted.pilot.paused && proposals.every(proposal => proposal.projectId === piloted.id)) {
					const { maxSessions } = piloted.pilot;
					const room = pilotRoom(piloted, this.#deps.running());
					const later = proposals.slice(room).map(proposal => `- ${proposal.title}: not started: at the cap of ${maxSessions} step sessions; start it when one finishes.`);
					return [...(await this.#startAll(proposals.slice(0, room))), ...later].join("\n");
				}
				const question = { id: "sessions", question: "Which of these sessions should start? Each runs on its own, alongside this one.", header: null, options: proposals.map(rowOf), multi: true, recommended: null };
				const answer = await session.ask({ id: `start-${randomUUID()}`, title: proposals.length === 1 ? "Start a session?" : `Start ${proposals.length} sessions?`, deadline: null, kind: "ask", questions: [question] }, signal);
				const picked = answer.kind === "ask" ? new Set(answer.answers[0]?.selected ?? []) : new Set<string>();
				const chosen = proposals.filter(proposal => picked.has(proposal.title));
				const note = answer.kind === "ask" ? answer.answers[0]?.custom : null;
				if (chosen.length === 0) return `The user started none of the sessions${note ? ` and wrote: ${note}` : ""}. Do the work in this session or ask what they want instead; do not propose them again this turn.`;
				const lines = await this.#startAll(chosen);
				const skipped = proposals.filter(proposal => !picked.has(proposal.title)).map(proposal => proposal.title);
				return [...lines, ...(skipped.length > 0 ? [`The user left out: ${skipped.join(", ")}; do that work here or not at all.`] : []), ...(note ? [`The user also wrote: ${note}`] : [])].join("\n");
			},
		};
	}

	/** Starts each of `proposals` at once, with one line each on how its start went. */
	#startAll(proposals: readonly Proposal[]): Promise<string[]> {
		return Promise.all(
			proposals.map(async proposal => {
				const prompt = proposal.projectId === null ? proposal.prompt : `${proposal.prompt}\n\n${STEP_DUTIES}`;
				const request = newSessionRequest(proposal.cwd, prompt, {
					branch: proposal.branch === null ? null : { kind: "work", name: proposal.branch },
					projectId: proposal.projectId,
					stepIds: proposal.stepIds,
				});
				if (proposal.machine) return this.#startThere(proposal.title, request, proposal.machine);
				const result = await this.#deps.start(request);
				if (!result.ok) return `- ${proposal.title}: did not start: ${result.error}`;
				const sessionId = this.#deps.session(result.instanceId)?.sessionId;
				if (!sessionId) return `- ${proposal.title}: exited as it started.`;
				return `- ${proposal.title}: started as [${proposal.title}](#session/${sessionId}), id ${sessionId}.`;
			}),
		);
	}

	/** Starts `request` on `machine`, with one line on how it went; a machine that went offline since the card says so. */
	async #startThere(title: string, request: NewSessionRequest, machine: { id: string; name: string }): Promise<string> {
		const result = await this.#deps.machines.start(request, machine.id).catch((error: unknown): RemoteStart => ({ ok: false, error: errorText(error) }));
		if (!result.ok) return `- ${title}: did not start on ${machine.name}: ${result.error}`;
		const { sessionId } = result;
		if (sessionId === null) return `- ${title}: started on ${machine.name}; the sidebar lists it under ${machine.name}.`;
		return `- ${title}: started on ${machine.name} as [${title}](#session/${sessionId}), id ${sessionId}; message it with resume_session, since wait_for_session waits only on this computer's sessions.`;
	}
}

/** What the dashboard adds to every step session's first message, whatever its Pilot wrote. */
export const STEP_DUTIES = "Once your step's work lands, in that same turn tick your step with project_update, log one line, and call end_session, without asking. When you are blocked or need an approval, ask the project's Pilot with resume_session, naming this session's id, then end your turn.";
