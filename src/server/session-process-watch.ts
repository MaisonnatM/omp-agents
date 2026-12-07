/** The dashboard's {@link SessionProcessWatch}, over the live sessions, the process settings, the computer's memory, and every port's keepers. */
import { statSync } from "node:fs";
import { availableParallelism, loadavg } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { errorText } from "../json";
import { endKept, listAllKeepers } from "../keeper-link";
import { readMemory } from "../memory-reading";
import { ompDaemons } from "../omp/daemons";
import { readSessionFile, sessionsDir } from "../omp/sessions";
import { displayPath, privateSessionsDir } from "../paths";
import { readProcessTableWithFootprints } from "../process-census";
import type { PrivateDeleting } from "../shared/notices";
import type { WaitingWork } from "../shared/resources";
import { awaitsScheduled, awaitsSubagents, type EndCause, type RosterHost, type SessionAsleep, type StartRequest } from "../shared/sessions";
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

/** How often a new session that holds its first prompt for memory asks again whether it fits. */
const ROOM_RETRY_MS = 15_000;

/** A new session asleep: where it runs, why it waits, and the first prompt it holds. */
export interface HeldStart {
	instanceId: string;
	cwd: string;
	reason: string;
	prompt: string;
}

/**
 * The new sessions that started while memory was short and hold their first prompt until the next session fits, which
 * their rows show as asleep and Resources lists under Waiting.
 */
export class RoomWaits {
	readonly #waits = new Set<WaitingWork>();
	readonly #asleep = new Map<string, { asleep: SessionAsleep; release: (send: boolean) => void }>();

	constructor(
		/** Discards idle sessions while sessions hold too much memory; the reason the next session does not fit yet, else null. */
		private readonly makeRoom: () => Promise<string | null>,
		private readonly stopping: AbortSignal,
		/** A session fell asleep or woke, which changes its row. */
		private readonly changed: () => void,
		private readonly retryMs = ROOM_RETRY_MS,
	) {}

	waiting(): WaitingWork[] {
		return [...this.#waits];
	}

	/** What session `instanceId` waits on while it holds its first prompt, `null` once it sent it. */
	asleep(instanceId: string): SessionAsleep | null {
		return this.#asleep.get(instanceId)?.asleep ?? null;
	}

	/**
	 * Makes room for `request`'s session, discarding idle sessions as it can, and says why a new one should hold its first
	 * prompt, `null` when it fits. A resume or a fork never holds, since you asked for that very session.
	 */
	async admit(request: StartRequest): Promise<string | null> {
		const reason = await this.makeRoom();
		return request.kind === "new" ? reason : null;
	}

	/**
	 * Holds `held`'s first prompt, asking for room every retry, then sends it through `send` once the session fits or
	 * {@link wake} wakes it, exactly once. A session no longer `alive`, or a server stopping, drops it unsent.
	 */
	hold(held: HeldStart, send: () => void, alive: () => boolean): void {
		const since = Date.now();
		const queued: WaitingWork = { kind: "session", label: displayPath(held.cwd), since };
		const woken = new AbortController();
		const release = (deliver: boolean): void => {
			if (!this.#asleep.delete(held.instanceId)) return;
			this.#waits.delete(queued);
			woken.abort();
			if (deliver) send();
			this.changed();
		};
		this.#asleep.set(held.instanceId, { asleep: { reason: held.reason, since, prompt: held.prompt }, release });
		this.#waits.add(queued);
		this.changed();
		const until = AbortSignal.any([this.stopping, woken.signal]);
		void (async () => {
			let waits: string | null = held.reason;
			try {
				while (waits !== null && !until.aborted && alive()) {
					await sleep(this.retryMs, undefined, { signal: until }).catch(() => {});
					if (!until.aborted) waits = await this.makeRoom();
				}
			} catch (error) {
				// A failed ask for room sends the prompt rather than losing it.
				console.error(`omp-agents: cannot make room for a new session: ${errorText(error)}`);
			} finally {
				release(!this.stopping.aborted && alive());
			}
		})();
	}

	/** Sends session `instanceId`'s held first prompt now, whatever memory holds; nothing when it holds none. */
	wake(instanceId: string): void {
		this.#asleep.get(instanceId)?.release(true);
	}
}
