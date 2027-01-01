/** What each live session runs besides omp, as the Browser's dev servers come from it, and the idle stop's setting. */
import { isObject, type Parsed } from "../json";

/** Something a live session runs besides omp itself. */
export interface SessionProcess {
	/** Opaque, stable while it runs; the stop request names it. */
	id: string;
	/** `job`: a process group under the session's omp. `service`: a unit omp's daemon runs for it in its project. */
	kind: "job" | "service";
	/** A service no session owns, such as omp's shared browser, which every live session of the project uses. */
	shared: boolean;
	/** What to show: a job's top process's command line, a service's daemon name plus command. */
	label: string;
	/** The summed resident memory of the job's process group, or of the daemon and what it started. */
	memoryBytes: number;
	/** The summed `ps` CPU percent of the same processes, each a percent of one core. */
	cpuPercent: number;
	processCount: number;
	/** The TCP ports its processes listen on, sorted, such as a dev server's. */
	ports: number[];
	/** In ms since the epoch. */
	startedAt: number;
	/** When the idle stop ends it; null while a session it serves is busy, the idle stop is off, or this server does not run unattended work. */
	stopsAt: number | null;
}

export interface SessionProcesses {
	/** omp and the helpers in its own process group, its MCP servers. Not stoppable here. */
	omp: { memoryBytes: number; cpuPercent: number; processCount: number };
	/** Biggest memory first. */
	processes: SessionProcess[];
}

/** One live session's processes, as `GET /api/session-processes` lists every live session's. */
export interface LiveSessionProcesses extends SessionProcesses {
	instanceId: string;
	/**
	 * The ports other servers on this computer listen on, sorted: every listener but the session's own and another
	 * checkout of the same app, such as an API in Docker. The Browser leaves a redirect to one of them where it goes.
	 */
	otherPorts: number[];
}

/** The body of `PUT /api/session-processes/stop`. */
export interface ProcessStop {
	instanceId: string;
	id: string;
}

/** The body of `PUT /api/session-processes/start-server`. */
export interface DevServerRequest {
	instanceId: string;
	/** The port to start it on, such as a stopped page's; absent for a free one. */
	port?: number;
}

/** Whether a server answers at an address on this computer, as `GET /api/local-page?url=` says. */
export interface LocalPage {
	answers: boolean;
}

/**
 * What **Start dev server** did: started the session's dev server, which listens on `port` once ready, with `command`,
 * or could not, for the reason `fallback` holds, which the page hands the session with its prompt.
 */
export type DevServerStart = { started: { port: number; command: string } } | { fallback: string };

/** A session's playground page, as its header links it. */
export interface SessionPlayground {
	url: string;
	/** A server answers at `url`'s port. */
	running: boolean;
	/** The session's transcript holds the command that served it, so the dashboard can run it again. */
	restartable: boolean;
}

/** The body of `PUT /api/session-playground/start`: a session's id, and the playground address it served. */
export interface PlaygroundStart {
	sessionId: string;
	url: string;
}

export interface ProcessSettings {
	/** null: never stop idle processes. */
	stopIdleAfterMinutes: number | null;
	/** null: never stop idle sessions' omp. */
	stopIdleSessionsAfterHours: number | null;
	/** null: never discard idle sessions. */
	discardIdleAfterMinutes: number | null;
}

/** The idle stops the page offers, in minutes; `null` is off. */
export const STOP_IDLE_CHOICES = [null, 15, 30, 60, 120] as const;

/** The idle session stops the page offers, in hours; `null` is off. */
export const STOP_IDLE_SESSION_CHOICES = [null, 4, 12, 24, 72] as const;

/** How long a session idles before it is discarded, in minutes, as the page offers it; `null` is off. */
export const DISCARD_IDLE_CHOICES = [null, 10, 20, 30, 60] as const;

export const DEFAULT_PROCESS_SETTINGS: ProcessSettings = { stopIdleAfterMinutes: 30, stopIdleSessionsAfterHours: 12, discardIdleAfterMinutes: 20 };

/** Settings that name one of {@link STOP_IDLE_CHOICES}, {@link STOP_IDLE_SESSION_CHOICES}, and {@link DISCARD_IDLE_CHOICES}, as `processes.json` and `PUT /api/process-settings` hold them. */
export function parseProcessSettings(value: unknown): Parsed<ProcessSettings> {
	if (!isObject(value)) return null;
	const minutes = STOP_IDLE_CHOICES.find(choice => choice === value.stopIdleAfterMinutes);
	const hours = STOP_IDLE_SESSION_CHOICES.find(choice => choice === value.stopIdleSessionsAfterHours);
	const discard = DISCARD_IDLE_CHOICES.find(choice => choice === value.discardIdleAfterMinutes);
	return minutes === undefined || hours === undefined || discard === undefined ? null : { ok: { stopIdleAfterMinutes: minutes, stopIdleSessionsAfterHours: hours, discardIdleAfterMinutes: discard } };
}
