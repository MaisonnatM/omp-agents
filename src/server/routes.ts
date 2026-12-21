/**
 * The HTTP API the page reads and writes omp's settings, analytics, pull requests, git checkouts, worktrees,
 * the workspaces Settings adds and hides, the machine's load, the terminal panel's shells, the integrations, the model providers omp signs in to, prompt images, the text files agent text names through, each module's own routes, and the dashboard's own build and update.
 * Every read goes through `get` and every write through `write`; each route group takes only the part of {@link RouteEnv} it reads.
 */
import { isObject } from "../json";
import { type ModuleCore, moduleRoutes } from "../modules";
import type { Integrations } from "../integrations";
import { readCollabAutoStart, shareTerminalSessions } from "../omp/config";
import { translateToFrench } from "../omp/translate";
import { isTerminalAccess } from "../shared/readiness";
import { answer, fail, type Guards } from "./http";
import { activityRoutes, type ActivityRoutesEnv } from "./activity-routes";
import { readStarterKitStatus } from "../readiness";
import { storageRoutes, type StorageRoutesEnv } from "./storage-routes";
import { routeKit, type Routes, type SessionRoutesEnv } from "./route-kit";
import { dashboardRoutes, type DashboardRoutesEnv } from "./dashboard-routes";
import { readThemes } from "../themes";
import { fileRoutes, type FileRoutesEnv } from "./file-routes";
import { integrationRoutes } from "./integration-routes";
import { processRoutes, type ProcessRoutesEnv } from "./process-routes";
import { providerRoutes } from "./provider-routes";
import { pullRequestRoutes, type PullRequestRoutesEnv } from "./pull-request-routes";
import { shipStatusRoutes } from "./ship-status-routes";
import { loadShipStatus } from "../ship-status";
import { sessionRoutes } from "./session-routes";
import { phoneAccessRoutes, type PhoneAccessRoutesEnv } from "./phone-access-routes";
import { machineRoutes } from "./machine-routes";
import { sshAccessRoutes, type SshAccessRoutesEnv } from "./ssh-access-routes";
import type { Machines } from "./machines";
import { syncRoutes, type SyncRoutesEnv } from "./sync-routes";
import { artifactRoutes, type ArtifactRoutesEnv } from "./artifact-routes";
import { studioRoutes } from "./studio-routes";
import { studioNitpickRoutes } from "./studio-nitpick-routes";
import { studioStyleRoutes } from "./studio-style-routes";
import { trajectoryRoutes, type TrajectoryRoutesEnv } from "./trajectory-routes";
import { routineRoutes, type RoutineRoutesEnv } from "./routine-routes";
import { programStatusRoutes, type ProgramStatusRoutesEnv } from "./program-status-routes";

/** Everything the HTTP API reads, by concern. */
export interface RouteEnv {
	guards: Guards;
	sessions: SessionRoutesEnv;
	integrations: Integrations;
	files: FileRoutesEnv;
	artifacts: ArtifactRoutesEnv;
	/** The whole text of the Trajectory steps the stream cut. */
	trajectories: TrajectoryRoutesEnv;
	pullRequests: PullRequestRoutesEnv;
	dashboard: DashboardRoutesEnv;
	sync: SyncRoutesEnv;
	/** The page's activity events, for Settings › Activity. */
	activity: ActivityRoutesEnv;
	processes: ProcessRoutesEnv;
	storage: StorageRoutesEnv;
	phoneAccess: PhoneAccessRoutesEnv;
	/** Settings › Machines: the other computers this one paired with. */
	machines: Machines;
	/** Settings › SSH access: this computer's SSH server and its keys, and the key this computer adds on a machine. */
	ssh: SshAccessRoutesEnv;
	/** What a routine's webhook reads and starts. */
	routines: RoutineRoutesEnv;
	/** What a program outside the dashboard's terminals reports its status to. */
	programStatus: ProgramStatusRoutesEnv;
	/** What the modules' routes read of the core. */
	modules: ModuleCore;
}

/** Every `/api/*` route, by path and method. */
export function createRoutes(env: RouteEnv): Routes {
	const kit = routeKit(env.guards);
	const routes: Routes = {
		...sessionRoutes(kit, env.sessions),
		"/api/readiness/starter-kit": { GET: kit.get(() => answer(readStarterKitStatus)) },
		"/api/readiness/terminal-sessions": {
			GET: kit.get(() => answer(readCollabAutoStart)),
			PUT: kit.write(
				(body) => (isObject(body) && isTerminalAccess(body.access) ? body.access : fail(400, "Expected { access } of view or control")),
				async (access) => {
					await shareTerminalSessions(access);
					return readCollabAutoStart();
				},
			),
		},
		// A long reply takes the smol model longer than the server's idle timeout to write.
		"/api/translate": {
			PUT: (req, server) => {
				server.timeout(req, 0);
				return kit.write(
					(body) => (isObject(body) && typeof body.text === "string" && body.text.trim() ? body.text : fail(400, "Expected { text } to translate")),
					async (text) => ({ text: await translateToFrench(text) }),
				)(req, server);
			},
		},
		/** `GET /api/themes`: the dashboard themes in `~/.omp/agent/dashboard-themes/`, each `ThemeEntry` a theme or why its files are not one. */
		"/api/themes": { GET: kit.get(() => answer(() => readThemes())) },
		...integrationRoutes(kit, env.integrations),
		...providerRoutes(kit),
		...pullRequestRoutes(kit, env.pullRequests),
		...shipStatusRoutes(kit, loadShipStatus),
		...fileRoutes(kit, env.files),
		...artifactRoutes(kit, env.artifacts),
		...studioRoutes(kit, env.artifacts),
		...studioNitpickRoutes(kit, env.artifacts),
		...studioStyleRoutes(kit, env.artifacts),
		...trajectoryRoutes(kit, env.trajectories),
		...dashboardRoutes(kit, env.dashboard),
		...syncRoutes(kit, env.sync),
		...processRoutes(kit, env.processes),
		...storageRoutes(kit, env.storage, env.sessions),
		...moduleRoutes(kit, env.modules),
		...phoneAccessRoutes(env.guards, env.phoneAccess),
		...machineRoutes(env.guards, env.machines),
		...sshAccessRoutes(env.guards, env.ssh, env.machines),
		...routineRoutes(env.guards, env.routines),
		...programStatusRoutes(env.guards, env.programStatus),
	};
	return { ...routes, ...activityRoutes(kit, env.activity, routes) };
}
