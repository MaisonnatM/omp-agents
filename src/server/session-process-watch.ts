/** The dashboard's {@link SessionProcessWatch}, over the live sessions, the process settings, the computer's memory, and every port's keepers. */
import { statSync } from "node:fs";
import { availableParallelism, loadavg } from "node:os";
import { basename, dirname, join } from "node:path";
import { endKept, listAllKeepers } from "../keeper-link";
import { readMemory } from "../memory-reading";
import { ompDaemons } from "../omp/daemons";
import { readSessionFile, sessionsDir } from "../omp/sessions";
import { displayPath, privateSessionsDir } from "../paths";
import { readProcessTableWithFootprints } from "../process-census";
import type { PrivateDeleting } from "../shared/notices";
import type { WaitingWork } from "../shared/resources";
import { awaitsScheduled, awaitsSubagents, type EndCause, type RosterHost, type StartRequest } from "../shared/sessions";
import type { LiveSessions } from "./live-sessions";
import { PrivateSessions } from "./private-sessions";
import type { ProcessSettingsFile } from "./process-settings-file";
import type { ResourceHistory } from "./resource-history";
import { readAppOf, readCwds, readListeningPorts, readOpenSessionFiles, readSessionFiles, SessionProcessWatch, stopProcesses } from "./session-processes";

/** The dashboard's parts the process watch reads. */
export interface SessionProcessWatchParts {
	sessions: LiveSessions;
	hosts(): RosterHost[];
	pathOf(sessionId: string): string | null;
	owner(): boolean;
	processSettings: ProcessSettingsFile;
	/** This port's private sessions, which a private stray's end deletes. */
	privateSessions: PrivateSessions;
	history: ResourceHistory;
	/** The port this server listens on. */
	port: number;
	/** The private sessions the idle session stop deletes within five minutes. */
	warn(warnings: PrivateDeleting[]): void;
	/** The idle stop, the memory stop, or a discard ended session `sessionId`: always one of `SLEEP_CAUSES`, so it keeps its project's Pilot role and steps. */
	ended(sessionId: string, cause: EndCause): void;
}

export function sessionProcessWatch({ sessions, hosts, pathOf, owner, processSettings, privateSessions, history, port, warn, ended }: SessionProcessWatchParts): SessionProcessWatch {
	return new SessionProcessWatch({
		...ompDaemons(),
		readTable: readProcessTableWithFootprints,
		readPorts: readListeningPorts,
		readCwds,
		readSessionFiles,
		readOpenSessionFiles: pids => readOpenSessionFiles(pids, sessionsDir),
		titleOf: async file => (await readSessionFile(file))?.title ?? null,
		appOf: readAppOf,
		stopProcesses,
		sessions: () =>
			hosts().map(row => ({
				instanceId: row.instanceId,
				// Named as the sidebar names a live session.
				title: row.sessionName ?? basename(row.cwd),
				sessionId: row.sessionId,
				file: sessions.transcriptPath(row.instanceId, null, pathOf),
				pid: row.pid,
				cwd: row.cwd,
				status: row.status,
				waitsOnWork: awaitsSubagents(row) || awaitsScheduled(row),
				stopsWhenIdle: row.source === "dashboard",
				private: row.source === "dashboard" && row.private,
			})),
		endSession: async (instanceId, cause) => {
			const session = sessions.started(instanceId);
			if (!session) return;
			await session.end();
			ended(session.sessionId, cause);
		},
		lastWrittenAt: instanceId => {
			const path = sessions.get(instanceId)?.transcriptPath(null, pathOf);
			return path ? (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? null) : null;
		},
		now: Date.now,
		owner,
		settings: () => {
			processSettings.reload();
			return processSettings.value;
		},
		readMemory,
		readLoad: () => {
			const [average = 0] = loadavg();
			return { average, cores: availableParallelism(), at: Date.now() };
		},
		readKeepers: () => listAllKeepers(),
		port,
		endStray: async keeper => {
			await endKept(keeper);
			if (!keeper.private) return;
			// Another port's private session lives in that port's directory; its server, gone, kept no pins of it here.
			const purger = keeper.port === port ? privateSessions : new PrivateSessions({ root: join(dirname(privateSessionsDir), String(keeper.port)), unpin: () => {} });
			await purger.purge(keeper.instanceId);
		},
		record: sample => void history.record(sample),
		warn,
	});
}

/** How often a new session that waits for memory asks again whether it fits. */
const ROOM_RETRY_MS = 15_000;

/** The new sessions that wait for memory before they start, which Resources lists under Waiting. */
export class RoomWaits {
	readonly #waits = new Set<WaitingWork>();

	constructor(
		/** Discards idle sessions while sessions hold too much memory; null once the next session fits. */
		private readonly makeRoom: () => Promise<unknown | null>,
		private readonly stopping: AbortSignal,
	) {}

	waiting(): WaitingWork[] {
		return [...this.#waits];
	}

	/** Makes room for `request`'s session, then holds a new one until it fits. A resume or a fork never waits, since you asked for that very session. */
	async admit(request: StartRequest): Promise<void> {
		let waits = await this.makeRoom();
		if (waits === null || request.kind !== "new") return;
		const queued: WaitingWork = { kind: "session", label: displayPath(request.cwd), since: Date.now() };
		this.#waits.add(queued);
		try {
			while (waits !== null && !this.stopping.aborted) {
				await Bun.sleep(ROOM_RETRY_MS);
				waits = await this.makeRoom();
			}
		} finally {
			this.#waits.delete(queued);
		}
	}
}
