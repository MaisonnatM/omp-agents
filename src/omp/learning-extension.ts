/**
 * omp-agents Learning in a session: the `learning` tool, which reads the Learning module's tracks with the requests its
 * inbox still holds, and leaves one request per call in that inbox for the dashboard, the one writer of `learning.json`.
 * It checks the request as the dashboard will, with `agentLearningChanges`, before it leaves it, so a refusal reaches the
 * agent with its reason. The dashboard loads it with `omp -e` into every session it starts, with the flags that name both paths.
 */
import { randomUUID } from "node:crypto";
import { inbox } from "../../templates/omp/agent/extensions/inbox/client";
import { isObject, parseJson } from "../json";
import { type AgentLearningRequest, agentLearningChanges, withAgentChanges } from "../learning-agent";
import { parseLearningState } from "../learning-parse";
import { localDay } from "../shared/days";
import { CONFIDENT, EMPTY_LEARNING, FIRST_BUCKETS, type LearningState, MAX_SKILLS, MISTAKE_OUTCOMES, newTrack, type Track } from "../shared/learning";
import { type ExtensionApi, type ExtensionTool, flagValue, readText, reply } from "./extension-kit";

const LEARNING_TOOL = "learning";

/** The flags that name the Learning module's file and the inbox a session leaves its changes in. */
export const LEARNING_FLAGS = {
	file: "omp-agents-learning-file",
	inbox: "omp-agents-learning-inbox",
} as const;

/** Where a session reads the Learning module and leaves its changes. */
export interface LearningPaths {
	file: string;
	inbox: string;
}

const ACTIONS = ["list", "read", "skill_map", "add_track", "set_goal", "set_skills", "first_try", "add_source", "add_mistake", "edit_mistake", "set_next", "add_test"] as const;
type Action = (typeof ACTIONS)[number];

/** The approval tier each action runs on: the reads have no side effect, and the others leave a request. */
const APPROVAL: Record<Action, "read" | "write"> = {
	list: "read",
	read: "read",
	skill_map: "read",
	add_track: "write",
	set_goal: "write",
	set_skills: "write",
	first_try: "write",
	add_source: "write",
	add_mistake: "write",
	edit_mistake: "write",
	set_next: "write",
	add_test: "write",
};

export interface LearningParams {
	action: Action;
	track?: string;
	title?: string;
	start?: string;
	target?: string;
	goal?: unknown;
	skills?: unknown;
	answer?: string;
	confidence?: number;
	source?: unknown;
	mistake?: unknown;
	next?: unknown;
	test?: unknown;
}

const APPLIES = "The dashboard applies it, and while the dashboard is stopped the change waits for it.";

const DESCRIPTION = [
	"The user's learning tracks, which the dashboard's Learning page shows: what they learn, from where they are to where they want to be, such as « Maths : rattraper de la 5e jusqu'à la 2nde ». Pick one action; every action but list and add_track names its `track` by id.",
	"- list: each track's id, title, start, and target.",
	"- read: one track whole as JSON: its goal, skills, first try, sources, mistakes, next exercise, and weekly tests.",
	`- skill_map: the track's skills as a \`\`\`skill-map block's JSON, ready to draw.`,
	"- add_track: a new track from `title`, `start`, and `target`.",
	"- set_goal: replaces the goal with `goal`, {situation: the real situation the skill is for, time: how much time it gets, tools: what is at hand, success: what success looks like}.",
	`- set_skills: replaces the skill map with \`skills\`, at most ${MAX_SKILLS} [{name, level: 0 unaware, 1 heard of it, 2 can follow along, 3 can do with help, 4 independent, 5 can teach it, firstBucket: where the day-one exam left it, ${FIRST_BUCKETS.join(" | ")} (done alone, with a hint, not even with a hint)}]. A skill that leaves firstBucket out keeps the one it has.`,
	"- first_try: saves the final exam's first try, taken on day one before any lesson, from `answer`, the learner's words verbatim, and `confidence`, 1 a guess to 5 sure. It is saved once and never overwritten.",
	"- add_source: adds `source` for one gap, {gap: the subskill's name, term: the practitioners' word for it, title: the primary source down to the exact section, page, or timestamp, url: its address, or empty, explanation: one good explanation, example: a real example, counterExample: a real counter-example}.",
	`- add_mistake: adds \`mistake\`, {trying: what the learner was doing, said: their words quoted, missed, confidence: 1-5, hint: the smallest hint that unblocked it, recheck: what to give later in a different setting, at: YYYY-MM-DD, default today}.`,
	`- edit_mistake: changes the fields \`mistake\` gives of the mistake its id names, such as outcome: ${MISTAKE_OUTCOMES.join(" | ")} once rechecked.`,
	"- set_next: replaces the one next exercise with `next`, {assignment, at: YYYY-MM-DD, default today}, or clears it with null. A track keeps one next exercise, never a backlog.",
	"- add_test: adds the end of week's unseen test `test`, {assignment, result, at: YYYY-MM-DD, default today}, taken without AI.",
	`Teach the method, in 30 minutes a day. Before any lesson, ask about the real situation the skill is for and save it with set_goal. Take the first try before teaching anything, and sort each subskill it needed into its firstBucket. Give the smallest hint first, and let the learner retry. Cite practitioners' primary sources down to the section or the timestamp; never invent a source, a quote, or a result. Practice in the form problems really arrive in that situation, without naming the problem type, and stop before the outcome so the learner decides. Quote each mistake as the learner made it; one made with confidence ${CONFIDENT} or more is confident but wrong, and is rechecked first. Revisit an old mistake later in a different setting, and save its outcome.`,
	"An agent never renames, archives, or removes a track, a source, or a mistake; the user does that on the Learning page.",
].join("\n");

/** `value` as the JSON it names: a model sometimes sends an object parameter as its JSON text. */
function jsonParam(name: string, value: unknown): unknown {
	if (typeof value !== "string") return value;
	const parsed = parseJson(value);
	if (parsed === undefined) throw new Error(`${name} is not valid JSON.`);
	return parsed;
}

/** `value` as an object, or why it is not one. */
function objectParam(name: string, value: unknown): Record<string, unknown> {
	const parsed = jsonParam(name, value);
	if (!isObject(parsed) || Array.isArray(parsed)) throw new Error(`${name} must be an object.`);
	return parsed;
}

/** `learning.json` with the requests its inbox still holds, oldest first, as the dashboard will apply them. */
export const readLearning = ({ file, inbox: dir }: LearningPaths): LearningState =>
	withAgentChanges(parseLearningState(parseJson(readText(file))) ?? EMPTY_LEARNING, inbox<AgentLearningRequest>(dir).waiting());

/** The paths the dashboard's flags name, or why the session has none. */
function pathsOf(pi: ExtensionApi): LearningPaths {
	const file = flagValue(pi, LEARNING_FLAGS.file);
	const inbox = flagValue(pi, LEARNING_FLAGS.inbox);
	if (file === null || inbox === null) throw new Error("The dashboard did not name the Learning module's files, so this session has no Learning module.");
	return { file, inbox };
}

function learningTool(pi: ExtensionApi): ExtensionTool<LearningParams> {
	const { Type } = pi.typebox;
	const object = (description: string) => Type.Optional(Type.Unknown({ description }));
	return {
		name: LEARNING_TOOL,
		label: "Learning",
		description: DESCRIPTION,
		parameters: Type.Object({
			action: Type.Union(
				ACTIONS.map(action => Type.Literal(action)),
				{ description: "What to do." },
			),
			track: Type.Optional(Type.String({ description: "The track's id, from list; every action but list and add_track needs it." })),
			title: Type.Optional(Type.String({ description: "add_track: the track's title, such as « Surf : passer du niveau 2 au niveau 4 »." })),
			start: Type.Optional(Type.String({ description: "add_track: where the learner is, such as « niveau 2 »." })),
			target: Type.Optional(Type.String({ description: "add_track: where the learner wants to be, such as « niveau 4 »." })),
			goal: object("set_goal: {situation, time, tools, success}."),
			skills: object(`set_skills: the whole skill map, [{name, level 0-5, firstBucket: ${FIRST_BUCKETS.join(" | ")} | null}].`),
			answer: Type.Optional(Type.String({ description: "first_try: the learner's answer, verbatim." })),
			confidence: Type.Optional(Type.Integer({ description: "first_try: 1 a guess to 5 sure.", minimum: 1, maximum: 5 })),
			source: object("add_source: {gap, term, title, url, explanation, example, counterExample}."),
			mistake: object("add_mistake: the mistake; edit_mistake: its id and the fields to change."),
			next: object("set_next: {assignment, at}, or null to clear it."),
			test: object("add_test: {assignment, result, at}."),
		}),
		loadMode: "essential",
		approval: args => {
			const action = (args as Partial<LearningParams> | null)?.action;
			return action !== undefined && Object.hasOwn(APPROVAL, action) ? APPROVAL[action] : "write";
		},
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const paths = pathsOf(pi);
			const state = readLearning(paths);
			const sessionId = ctx.sessionManager.getSessionId();
			const leave = (change: Record<string, unknown>): void => {
				const result = agentLearningChanges(state, { sessionId, change });
				if ("error" in result) throw new Error(`The change was refused, so nothing was left for the dashboard: ${result.error}.`);
				inbox<AgentLearningRequest>(paths.inbox).leave(result.ok.request);
			};
			const trackOf = (): Track => {
				const track = state.tracks.find(({ id }) => id === params.track);
				if (!track) throw new Error(`track must be one of ${state.tracks.map(({ id }) => id).join(", ") || "the tracks, and there are none yet; add one with add_track"}.`);
				return track;
			};
			switch (params.action) {
				case "list":
					return reply(JSON.stringify(state.tracks.map(({ id, title, start, target, archived }) => ({ id, title, start, target, archived }))));
				case "read":
					return reply(JSON.stringify(trackOf()));
				case "skill_map": {
					const track = trackOf();
					if (track.skills.length === 0) return reply(`${track.title} has no skill map yet; set one with set_skills.`);
					return reply(`Draw it with this in a \`\`\`skill-map block:\n${JSON.stringify({ topic: track.title, subskills: track.skills.map(({ name, level }) => ({ name, level })) })}`);
				}
				case "add_track": {
					const id = randomUUID();
					leave({ op: "add-track", track: newTrack(id, params.title ?? "", params.start ?? "", params.target ?? "", new Date().toISOString()) });
					return reply(`Added track ${id}. ${APPLIES}`);
				}
				case "set_goal":
					leave({ op: "set-goal", trackId: trackOf().id, goal: jsonParam("goal", params.goal) });
					return reply(`Saved the goal. ${APPLIES}`);
				case "set_skills": {
					const track = trackOf();
					const skills = jsonParam("skills", params.skills);
					const kept = Array.isArray(skills)
						? skills.map(skill => (isObject(skill) && !Object.hasOwn(skill, "firstBucket") ? { ...skill, firstBucket: track.skills.find(({ name }) => name === skill.name)?.firstBucket ?? null } : skill))
						: skills;
					leave({ op: "set-skills", trackId: track.id, skills: kept });
					return reply(`Saved the skill map. ${APPLIES}`);
				}
				case "first_try":
					leave({ op: "set-first-try", trackId: trackOf().id, firstTry: { at: localDay(), answer: params.answer, confidence: params.confidence } });
					return reply(`Saved the first try. ${APPLIES}`);
				case "add_source": {
					const id = randomUUID();
					leave({ op: "add-source", trackId: trackOf().id, source: { ...objectParam("source", params.source), id } });
					return reply(`Added source ${id}. ${APPLIES}`);
				}
				case "add_mistake": {
					const id = randomUUID();
					leave({ op: "add-mistake", trackId: trackOf().id, mistake: { at: localDay(), outcome: null, ...objectParam("mistake", params.mistake), id } });
					return reply(`Added mistake ${id}. ${APPLIES}`);
				}
				case "edit_mistake": {
					const { id, ...fields } = objectParam("mistake", params.mistake);
					leave({ op: "edit-mistake", trackId: trackOf().id, id, fields });
					return reply(`Changed mistake ${String(id)}. ${APPLIES}`);
				}
				case "set_next": {
					const next = jsonParam("next", params.next);
					leave({ op: "set-next", trackId: trackOf().id, next: next === null || next === undefined ? null : { at: localDay(), ...objectParam("next", next) } });
					return reply(`${next === null || next === undefined ? "Cleared the next exercise" : "Saved the next exercise"}. ${APPLIES}`);
				}
				case "add_test": {
					const id = randomUUID();
					leave({ op: "add-test", trackId: trackOf().id, test: { at: localDay(), ...objectParam("test", params.test), id } });
					return reply(`Added test ${id}. ${APPLIES}`);
				}
				default: {
					const never: never = params.action;
					throw new Error(`action must be one of ${ACTIONS.join(", ")}, not ${String(never)}.`);
				}
			}
		},
	};
}

export default function learningExtension(pi: ExtensionApi): void {
	pi.registerFlag(LEARNING_FLAGS.file, { type: "string", description: "The omp-agents Learning module's file, which the learning tool reads." });
	pi.registerFlag(LEARNING_FLAGS.inbox, { type: "string", description: "The directory the learning tool leaves its changes in for the dashboard." });
	pi.registerTool(learningTool(pi));
}
