import { type DevServerRequest, type DevServerStart, type LiveSessionProcesses, type LocalPage, parseProcessSettings, type PlaygroundStart, type ProcessSettings, type ProcessStop, type SessionPlayground } from "../shared/processes";
import { isLoopbackUrl } from "../shared/desktop-bridge";
import type { ResourceSample, ResourcesView } from "../shared/resources";
import { HISTORY_DAYS } from "./resource-history";
import { pageAnswers, PlaygroundRefused } from "./session-playground";
import { parseDevServerRequest, parsePlaygroundStart, parseProcessStop } from "./wire";
import { answer, checked, fail } from "./http";
import type { RouteKit, Routes } from "./route-kit";

/** What the live sessions run besides omp, the start of a session's dev server, when the idle stop ends them, and who holds memory. */
export interface ProcessRoutesEnv {
	/** Every live session's processes, in roster order. */
	list(): Promise<LiveSessionProcesses[]>;
	/** Stops the session's process `id`, unless either no longer runs, and answers what every live session runs after. */
	stop(stop: ProcessStop): Promise<LiveSessionProcesses[]>;
	/** This Mac's memory, who holds it, what stops next, and the automatic stops so far. */
	resources(): Promise<ResourcesView>;
	/** The Resources page's samples of the last `hours`, oldest first. */
	history(hours: number): Promise<ResourceSample[]>;
	/** Starts live session `instanceId`'s dev server, on `port` when given, as a service it owns, else answers why it could not; rejects when the session no longer runs. */
	startServer(request: DevServerRequest): Promise<DevServerStart>;
	/** Session `sessionId`'s playground, at `listed` when a reply listed it for review; `null` when it has none. */
	playground(sessionId: string, listed: string | null): Promise<SessionPlayground | null>;
	/** Starts the server of a session's playground again; rejects with {@link PlaygroundRefused} for an unknown session or an address it did not serve. */
	startPlayground(start: PlaygroundStart): Promise<void>;
	settings(): ProcessSettings;
	changeSettings(settings: ProcessSettings): ProcessSettings;
}

/** `?hours=`, 1 to the 14 days the history keeps, else 24. */
function hoursOf(param: string | null): number {
	const hours = Number(param ?? 24);
	return Number.isFinite(hours) && hours >= 1 ? Math.min(hours, HISTORY_DAYS * 24) : 24;
}

/** The live sessions' processes, the stop of one, the start of a session's dev server, the idle stops' settings, and the Resources page's reads. */
export function processRoutes({ get, write }: RouteKit, env: ProcessRoutesEnv): Routes {
	return {
		"/api/session-processes": { GET: get(() => answer(() => env.list())) },
		"/api/resources": { GET: get(() => answer(() => env.resources())) },
		"/api/resources/history": { GET: get(params => answer(() => env.history(hoursOf(params.get("hours"))))) },
		"/api/session-processes/stop": {
			PUT: write(
				(body) => checked(parseProcessStop(body), "Expected { instanceId, id } naming a live session and one of its processes"),
				(stop) => env.stop(stop),
			),
		},
		"/api/session-processes/start-server": {
			PUT: write(
				(body) => checked(parseDevServerRequest(body), "Expected { instanceId, port? } naming a live session and a port from 1 to 65535 if any"),
				(request) => env.startServer(request),
			),
		},
		"/api/local-page": {
			GET: get(params => {
				const url = params.get("url");
				if (url === null || !isLoopbackUrl(url)) return fail(400, "Expected ?url= an address on this computer");
				return answer(async (): Promise<LocalPage> => ({ answers: await pageAnswers(url) }));
			}),
		},
		"/api/session-playground": {
			GET: get(params => {
				const session = params.get("session");
				const listed = params.get("url");
				if (!session || (listed !== null && !isLoopbackUrl(listed))) return fail(400, "Expected ?session= naming a session, and ?url= an address on this computer if any");
				return answer(() => env.playground(session, listed));
			}),
		},
		"/api/session-playground/start": {
			PUT: write(
				(body) => checked(parsePlaygroundStart(body), "Expected { sessionId, url } naming a session and an address on this computer"),
				async (start) => {
					await env.startPlayground(start);
					return { ok: true };
				},
				(err) => (err instanceof PlaygroundRefused ? fail(404, err.message) : null),
			),
		},
		"/api/process-settings": {
			GET: get(() => answer(async () => env.settings())),
			PUT: write(
				(body) => checked(parseProcessSettings(body), "Expected { stopIdleAfterMinutes, stopIdleSessionsAfterHours, discardIdleAfterMinutes }: minutes of null, 15, 30, 60, or 120, hours of null, 4, 12, 24, or 72, and discard minutes of null, 10, 20, 30, or 60"),
				async (settings) => env.changeSettings(settings),
			),
		},
	};
}
