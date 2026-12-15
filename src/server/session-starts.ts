/**
 * The `start_sessions` tool a dashboard session gets, which proposes new sessions, such as one per plan step that can
 * run alongside the others, asks the user in the caller's session which to start, and starts only those. A project's
 * Pilot session, while not paused, starts its own project's step sessions without asking, up to its cap. A proposal
 * may name another computer in Settings › Machines, where the session starts through the relay the page's start uses.
 */
import { randomUUID } from "node:crypto";
import { errorText } from "../json";
import type { RpcHostTool } from "../omp/module-types/rpc";
import { PLAIN_LAUNCH } from "../omp/rpc";
import { type MachineState, type MachineView, machineRefusal } from "../shared/machines";
import { type ProjectChange, type ProjectList, pilotedBy, pilotRoom } from "../shared/projects";
import { type NewSessionRequest, newSessionRequest, type StartResult, type UserAnswer, type UserRequest } from "../shared/sessions";
import type { SessionJoin } from "./start";

export const START_SESSIONS_TOOL = "start_sessions";
/** The most sessions one call proposes. */
export const MAX_STARTS = 6;

export interface SessionStartsDeps {
	/** The live session `instanceId` the dashboard started, which can show the dashboard's own questions. */
	session(instanceId: string): { sessionId: string; ask(request: UserRequest, signal: AbortSignal): Promise<UserAnswer> } | undefined;
	/** Starts `request`'s session, as the page's `start` does. */
	start(request: NewSessionRequest): Promise<StartResult>;
	/** The project list as saved now, which says which session is a project's Pilot. */
	projects(): ProjectList;
	/** The running sessions' ids, those on other machines included. */
	running(): ReadonlySet<string>;
	/** The computers in Settings › Machines, which a proposal's `machine` names by id. */
	machines(): Pick<MachineView, "id" | "name" | "state">[];
	/** Starts `request`'s session on machine `machineId`, through the relay the page's start goes through; rejects when the machine cannot take it. */
	startOn(machineId: string, request: NewSessionRequest): Promise<StartResult>;
	/** The omp session id of machine session `instanceId`, prefixed, once its machine lists it; `null` when it does not in time. */
	sessionIdOn(instanceId: string): Promise<string | null>;
	/** Applies `change` to the project list, which joins a session on another machine to its project here. */
	apply(change: ProjectChange): void;
}

/** How the tool's description names a machine's state. */
const STATE_WORDS: Record<MachineState["kind"], string> = { checking: "checking", online: "online", offline: "offline", "needs-update": "needs update" };

/** One session a call proposes. */
interface Proposal {
	title: string;
	cwd: string;
	branch: string | null;
	prompt: string;
	projectId: string | null;
	stepIds: string[];
	/** The id of the machine it starts on, `null` for this computer. */
	machine: string | null;
}

const text = (value: unknown, what: string): string => {
	if (typeof value !== "string" || !value.trim()) throw new Error(`${what} must be a non-empty string.`);
	return value.trim();
};
const textOrNull = (value: unknown, what: string): string | null => (value === null ? null : text(value, what));

/** The proposals in `value`, or why they are refused. */
function proposalsOf(value: unknown): Proposal[] {
	if (!Array.isArray(value) || value.length === 0 || value.length > MAX_STARTS) throw new Error(`sessions must list 1 to ${MAX_STARTS} sessions.`);
	const proposals = value.map((item: Record<string, unknown>, index): Proposal => {
		const at = `sessions[${index}]`;
		const stepIds = item.stepIds;
		if (!Array.isArray(stepIds) || stepIds.some(id => typeof id !== "string" || !id)) throw new Error(`${at}.stepIds must list step ids, or be empty.`);
		const projectId = textOrNull(item.projectId, `${at}.projectId`);
		if (stepIds.length > 0 && projectId === null) throw new Error(`${at}.stepIds needs its projectId.`);
		return { title: text(item.title, `${at}.title`), cwd: text(item.cwd, `${at}.cwd`), branch: textOrNull(item.branch, `${at}.branch`), prompt: text(item.prompt, `${at}.prompt`), projectId, stepIds, machine: textOrNull(item.machine, `${at}.machine`) };
	});
	if (new Set(proposals.map(p => p.title.toLowerCase())).size !== proposals.length) throw new Error("Each session needs its own title.");
	return proposals;
}

/** The machines `proposals` name, by id, or why one of them cannot start a session now: not in `machines`, offline, or on another build. */
function machinesOf(proposals: readonly Proposal[], machines: Pick<MachineView, "id" | "name" | "state">[]): Map<string, Pick<MachineView, "id" | "name">> {
	const byId = new Map(machines.map(machine => [machine.id, machine]));
	for (const { title, machine: id } of proposals) {
		if (id === null) continue;
		const machine = byId.get(id);
		if (!machine) throw new Error(`${title}: no computer in Settings › Machines has the id "${id}"; ${byId.size === 0 ? "none is added, so pass null for this computer" : `pass ${[...byId.keys()].join(" or ")}, or null for this computer`}.`);
		const refusal = machineRefusal(machine.name, machine.state);
		if (refusal !== null) throw new Error(`${title}: ${refusal}, so no session can start there now.`);
	}
	return byId;
}

/** The question card's row for `proposal`, which starts on machine `machine`, `null` for this computer: where it runs and the first line of its prompt. */
const rowOf = (proposal: Proposal, machine: string | null) => ({
	label: proposal.title,
	description: `${machine === null ? "" : `On ${machine} · `}${proposal.cwd}${proposal.branch ? ` · ${proposal.branch}` : ""} · ${proposal.prompt.split("\n")[0]!.slice(0, 160)}`,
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

	/** The start tool of session `caller`, whose description lists the machines as they are when it joins. */
	#toolFor(caller: string): RpcHostTool {
		const machines = this.#deps.machines();
		return {
			name: START_SESSIONS_TOOL,
			label: "Start sessions",
			description: [
				"Propose new dashboard sessions that run alongside this one, such as one per plan step no other step waits on; the user ticks which to start in a question card, and only those start.",
				"Use it when a plan has two or more independent steps, each big enough to land on its own branch; slices of one change stay subagents.",
				`List 1 to ${MAX_STARTS} sessions, each with its own title, an absolute or ~ \`cwd\`, a \`branch\` to work on (an existing one, else created from the default branch) or null to run in \`cwd\` as it is, and a self-contained \`prompt\`, since the new session sees nothing of this one.`,
				"`projectId` and `stepIds` make it join a project and claim those plan steps; null and [] for none.",
				machines.length === 0
					? "`machine` is null: no other computer is in Settings › Machines."
					: `\`machine\` is null for this computer, or the id of a computer in Settings › Machines to start the session there, \`cwd\` then being a path on that computer; as this session started they were: ${machines.map(machine => `${machine.id} (${machine.name}, ${STATE_WORDS[machine.state.kind]})`).join(", ")}. A session there joins its project here, but its own project_update and resume_session act on that computer, so wait on it with wait_for_session and tick its step yourself.`,
				"A project's Pilot session starts its own project's sessions without the card, up to the project's cap, and is told which it left for later.",
				"The answer links each started session; call wait_for_session on them to act once they finish. Never call it again in a turn where the user started none.",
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
								machine: { type: ["string", "null"], description: "The id of the computer in Settings › Machines it starts on; null for this computer." },
							},
							required: ["title", "cwd", "branch", "prompt", "projectId", "stepIds", "machine"],
							additionalProperties: false,
						},
					},
				},
				required: ["sessions"],
				additionalProperties: false,
			},
			loadMode: "essential",
			execute: async ({ sessions }, { signal }) => {
				const proposals = proposalsOf(sessions);
				const session = this.#deps.session(caller);
				if (!session) throw new Error("Only a session the dashboard runs can start sessions.");
				const machines = machinesOf(proposals, this.#deps.machines());
				const { projects } = this.#deps.projects();
				for (const proposal of proposals) {
					const project = proposal.projectId === null ? undefined : projects.find(each => each.id === proposal.projectId);
					if (project?.archivedAt) throw new Error(`Project "${project.name}" (${project.id}) is archived, so its sessions could not tick steps or log: restore it first with project_update restore, then start them.`);
				}
				const piloted = pilotedBy(this.#deps.projects(), session.sessionId);
				if (piloted?.pilot && !piloted.pilot.paused && proposals.every(proposal => proposal.projectId === piloted.id)) {
					const { maxSessions } = piloted.pilot;
					const room = pilotRoom(piloted, this.#deps.running());
					const later = proposals.slice(room).map(proposal => `- ${proposal.title}: not started: at the cap of ${maxSessions} step sessions; start it when one finishes.`);
					return [...(await this.#startAll(proposals.slice(0, room), machines)), ...later].join("\n");
				}
				const options = proposals.map(proposal => rowOf(proposal, proposal.machine === null ? null : machines.get(proposal.machine)!.name));
				const question = { id: "sessions", question: "Which of these sessions should start? Each runs on its own, alongside this one.", header: null, options, multi: true, recommended: null };
				const answer = await session.ask({ id: `start-${randomUUID()}`, title: proposals.length === 1 ? "Start a session?" : `Start ${proposals.length} sessions?`, deadline: null, kind: "ask", questions: [question] }, signal);
				const picked = answer.kind === "ask" ? new Set(answer.answers[0]?.selected ?? []) : new Set<string>();
				const chosen = proposals.filter(proposal => picked.has(proposal.title));
				const note = answer.kind === "ask" ? answer.answers[0]?.custom : null;
				if (chosen.length === 0) return `The user started none of the sessions${note ? ` and wrote: ${note}` : ""}. Do the work in this session or ask what they want instead; do not propose them again this turn.`;
				const lines = await this.#startAll(chosen, machines);
				const skipped = proposals.filter(proposal => !picked.has(proposal.title)).map(proposal => proposal.title);
				return [...lines, ...(skipped.length > 0 ? [`The user left out: ${skipped.join(", ")}; do that work here or not at all.`] : []), ...(note ? [`The user also wrote: ${note}`] : [])].join("\n");
			},
		};
	}

	/** Starts each of `proposals` at once, on the machine of `machines` it names, with one line each on how its start went. */
	#startAll(proposals: readonly Proposal[], machines: ReadonlyMap<string, Pick<MachineView, "id" | "name">>): Promise<string[]> {
		return Promise.all(
			proposals.map(async proposal => {
				const machine = proposal.machine === null ? null : machines.get(proposal.machine)!;
				const duties = proposal.projectId === null ? null : machine ? REMOTE_STEP_DUTIES : STEP_DUTIES;
				const request = newSessionRequest(proposal.cwd, duties ? `${proposal.prompt}\n\n${duties}` : proposal.prompt, {
					branch: proposal.branch === null ? null : { kind: "work", name: proposal.branch },
					// A machine's dashboard holds none of this one's projects: the session joins its project here once it starts.
					projectId: machine ? null : proposal.projectId,
					stepIds: machine ? [] : proposal.stepIds,
				});
				if (machine) return this.#startOn(proposal, request, machine);
				const result = await this.#deps.start(request);
				if (!result.ok) return `- ${proposal.title}: did not start: ${result.error}`;
				const sessionId = this.#deps.session(result.instanceId)?.sessionId;
				if (!sessionId) return `- ${proposal.title}: exited as it started.`;
				return `- ${proposal.title}: started as [${proposal.title}](#session/${sessionId}), id ${sessionId}.`;
			}),
		);
	}

	/** Starts `request`, of `proposal`, on `machine`, then joins the session to `proposal`'s project here; one line on how it went. */
	async #startOn(proposal: Proposal, request: NewSessionRequest, machine: Pick<MachineView, "id" | "name">): Promise<string> {
		let result: StartResult;
		try {
			result = await this.#deps.startOn(machine.id, request);
		} catch (err) {
			return `- ${proposal.title}: did not start on ${machine.name}: ${errorText(err)}`;
		}
		if (!result.ok) return `- ${proposal.title}: did not start on ${machine.name}: ${result.error}`;
		const sessionId = await this.#deps.sessionIdOn(result.instanceId);
		if (!sessionId) return `- ${proposal.title}: started on ${machine.name}, which has not listed it since; look for it under ${machine.name} in the sidebar before you start it again.`;
		const started = `- ${proposal.title}: started on ${machine.name} as [${proposal.title}](#session/${sessionId}), id ${sessionId}.`;
		if (proposal.projectId === null) return started;
		const { projectId, stepIds } = proposal;
		this.#deps.apply({ op: "join", projectId, sessionId });
		if (stepIds.length > 0) this.#deps.apply({ op: "claim-steps", projectId, stepIds, sessionId });
		return `${started} Its project_update and resume_session act on ${machine.name}, which does not hold this project, so it can neither tick its step nor reach you: wait on it with wait_for_session, then tick its step yourself.`;
	}
}

/** What the dashboard adds to every step session's first message, whatever its Pilot wrote. */
export const STEP_DUTIES = "Once your step's work lands, in that same turn tick your step with project_update, log one line, and call end_session, without asking. When you are blocked or need an approval, ask the project's Pilot with resume_session, naming this session's id, then end your turn.";

/** What the dashboard adds to the first message of a step session on another machine, whose own dashboard does not hold the project. */
export const REMOTE_STEP_DUTIES = "This session runs on another computer than its project's Pilot, so project_update and resume_session here cannot reach that project. Once your step's work lands, end your turn with one line on what landed, without calling end_session: the Pilot reads it with wait_for_session and ticks your step. When you are blocked or need an approval, say so in your last reply and end your turn.";
