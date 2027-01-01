/**
 * What the bell lists: a newer omp, routed model, or omp-agents build, a pull request whose next move is yours, a Slack message that
 * waits on you, a provider that stopped serving (a used-up plan window or prepaid credits that ran out), the dashboard
 * sessions that stopped mid-turn, the routine runs that errored, the projects whose plan is done that asked for it, and
 * a settings sync that waits on you.
 */
import type { ErroredRun } from "../routine-health";
import type { DashboardCommits, DashboardFailed } from "./dashboard-update";
import type { PullRequestSummary } from "./github";
import type { RebaseStop } from "./keep-rebased";
import type { YourMove } from "./moves";
import type { SyncProblem } from "./settings-sync";

export interface NamedModel {
	id: string;
	/** omp's name for it, such as `Claude Opus 5.6`. */
	name: string;
}

/** A model the routing or an agent names, `from`, and its newest version on the same provider, `to`. */
export interface ModelUpdate {
	provider: string;
	from: NamedModel;
	to: NamedModel;
	/** What names `from`: a role, such as `default`, a fallback chain, as `smol fallbacks`, an agent, or `task.perCallModelAllow`. */
	uses: string[];
}

const USES = new Intl.ListFormat("en", { type: "conjunction" });

/** `uses` as a sentence's subject and verb: `plan and default fallbacks use`, `smol uses`. */
export const usesClause = (uses: string[]): string => `${USES.format(uses)} ${uses.length === 1 ? "uses" : "use"}`;

export type NoticeStatus =
	| { state: "available" }
	| { state: "updating" }
	| { state: "updated"; note: string }
	| { state: "failed"; error: string };

/**
 * An omp release newer than the one installed, with what stops working until omp-agents' own fixes are ready for it
 * (`losses`, empty once they are), a newer version of a routed model, or `commits` new commits on `branch` at
 * origin past the commit the omp-agents server runs from its checkout, `running`.
 */
export type UpdateSubject =
	| { kind: "omp"; current: string; latest: string; losses: string[] }
	| ({ kind: "model" } & ModelUpdate)
	| ({ kind: "dashboard" } & DashboardCommits);

/** An older model that agents, or the models a `task` call may pick, name: no update to start, since it may sit in an agent's own file. */
export type AgentModelSubject = { kind: "agent-model" } & ModelUpdate;

/** omp-agents went back to `running` from an update whose build did not start, while origin still holds its commit: no update to start. */
export type UndoneSubject = { kind: "dashboard-failed" } & DashboardFailed;

/** A pull request of a workspace whose next move is yours, with the workspace directory a quick action on it starts in. */
export interface PullRequestSubject {
	kind: "pull-request";
	pr: PullRequestSummary;
	move: YourMove;
	cwd: string;
}

/**
 * A Slack message that waits on you: a mention of you in a channel, or the messages someone sent in a direct or group
 * message since you last wrote there, of which it holds the newest. `avatarUrl` is the author's Slack profile picture,
 * or `null` when Slack did not give it.
 */
export type SlackSubject = { kind: "slack"; from: string; avatarUrl: string | null; text: string; permalink: string } & (
	| { type: "mention"; channel: string }
	| { type: "dm" | "group-dm"; count: number }
);

/** A plan window `omp usage` reports used up; `resetCredits` counts the credits the plan holds. */
export interface PlanSubject {
	kind: "plan";
	provider: string;
	name: string;
	account: string | null;
	windowTitle: string;
	resetsAt: number | null;
	resetCredits: number;
}

/**
 * A provider whose latest requests failed because its prepaid credits ran out (a billing 402), since the first such
 * failure after its last request that worked: `failures` requests, the latest to `model` with `error`.
 */
export interface CreditsSubject {
	kind: "credits";
	provider: string;
	model: string;
	failures: number;
	since: number;
	error: string;
}

export type ProviderSubject = PlanSubject | CreditsSubject;

/** An interrupted dashboard session that stopped while its turn ran, with its listed file's title and `cwdDisplay`, each `null` while no listed file gives one. */
export interface StoppedSession {
	sessionId: string;
	title: string | null;
	cwdDisplay: string | null;
}

/** The interrupted dashboard sessions that stopped while their turn ran, which the page names as the sidebar names past sessions. */
export interface StoppedSubject {
	kind: "stopped";
	sessions: StoppedSession[];
}

/** The routine runs the daily heartbeat found that errored, oldest first. */
export interface RoutineHealthSubject {
	kind: "routine-health";
	runs: ErroredRun[];
}

/** A rebase **Keep rebased** stopped, on a conflict or a failure, which it does not try again until the pull request's head or its base moves. */
export type RebaseStoppedSubject = { kind: "rebase-stopped" } & RebaseStop;

/** A private session the idle session stop deletes at `deletesAt` unless it is used first, which the bell says five minutes before. */
export interface PrivateDeleting {
	sessionId: string;
	title: string;
	deletesAt: number;
}

export type PrivateDeletingSubject = { kind: "private-deleting" } & PrivateDeleting;

/** An agent's change to stored module `module` that its inbox set aside at `at`, malformed or refused, as the `~`-shortened `file`, with `why`; `projectId` is the project it names, if any. */
export interface SetAsideChange {
	module: string;
	file: string;
	why: string;
	projectId: string | null;
	at: number;
}

export type SetAsideSubject = { kind: "set-aside" } & SetAsideChange;

/** A project whose user asked for a notice once its plan is done, and every step of that plan is. */
export interface ProjectDone {
	projectId: string;
	name: string;
}

export type ProjectDoneSubject = { kind: "project-done" } & ProjectDone;

/** This computer runs on its battery while a session works, with `percent` of it left; `low` once that is under 30%. */
export interface BatterySubject {
	kind: "battery";
	percent: number;
	low: boolean;
}

/** Settings sync waits on you: files to choose a side for, a sync held for its many deletions, or syncs that keep failing. */
export type SyncSubject = { kind: "sync" } & SyncProblem;

export type NoticeSubject =
	| UpdateSubject
	| AgentModelSubject
	| UndoneSubject
	| PullRequestSubject
	| SlackSubject
	| ProviderSubject
	| StoppedSubject
	| RoutineHealthSubject
	| RebaseStoppedSubject
	| PrivateDeletingSubject
	| SetAsideSubject
	| ProjectDoneSubject
	| BatterySubject
	| SyncSubject;

export type NoticeKind = NoticeSubject["kind"];

/**
 * One notice. The id names what it is about in the state that made it, such as the versions of an update or a pull
 * request's move, so a new state is a new notice even after the last one was cleared. `at` is when the news came, in
 * ms since the epoch. `seen` is set once its toast showed or the user started its update, so it toasts once; `read`
 * once the user opened it or marked it read, which takes it out of the bell's unread count.
 */
export type Notice = { id: string; at: number; seen: boolean; read: boolean } & (
	| (UpdateSubject & { status: NoticeStatus })
	| AgentModelSubject
	| UndoneSubject
	| PullRequestSubject
	| SlackSubject
	| ProviderSubject
	| StoppedSubject
	| RoutineHealthSubject
	| RebaseStoppedSubject
	| PrivateDeletingSubject
	| SetAsideSubject
	| ProjectDoneSubject
	| BatterySubject
	| SyncSubject
);

/** `update` installs the release, rewrites the routing, or pulls omp-agents and restarts it; `seen` stops its toast; `read` takes it out of the unread count; `clear` hides it until its state changes; `restore` lists a cleared one again. */
export const NOTICE_OPS = ["update", "seen", "read", "clear", "restore"] as const;
export type NoticeOp = (typeof NOTICE_OPS)[number];
