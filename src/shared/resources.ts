/** What the dashboard knows about this computer's memory and who holds it: the types the server and the Resources page share. */

/** How hard the system presses on memory; `unknown` when it could not be read. */
export type Pressure = "normal" | "warn" | "critical" | "unknown";

/** One read of the computer's memory. */
export interface MemoryReading {
	pressure: Pressure;
	totalBytes: number;
	availableBytes: number;
	swapUsedBytes: number;
	swapOutBytesPerMin: number;
	/** Every byte macOS swapped out since it started, which the next read takes the rate from. */
	swapOutBytes: number;
	/** How many reads in a row were calmer than `pressure`; leaving warn or critical needs 2. */
	calmTicks: number;
	at: number;
}

/** Why an omp the roster does not list still runs. */
export type StrayReason = "unattached" | "orphan-port" | "foreign-live";

/** Who holds memory. */
export type Owner =
	| { kind: "session"; instanceId: string; title: string; private: boolean }
	/** `title` is that of the session file its omp holds open, as the Past list names it; `null` when none was found. */
	| { kind: "stray"; keeperId: string; port: number; reason: StrayReason; startedAt: number; title: string | null }
	| { kind: "mcp"; server: string; instanceId: string }
	/** One of a live session's jobs or services; `id` is what `PUT /api/session-processes/stop` takes. */
	| { kind: "process"; id: string; instanceId: string; label: string }
	| { kind: "heavy"; label: string; pid: number }
	| { kind: "dashboard"; part: "server" | "renderer" };

/** The memory one owner holds, and whether the Resources page can stop it. */
export interface Footprint {
	owner: Owner;
	memoryBytes: number;
	processCount: number;
	stoppable: boolean;
}

/** One stop the dashboard made without a click, and why. */
export interface AutoStop {
	owner: Owner;
	at: number;
	memoryBytes: number;
	because: "idle" | "stray" | "discard" | Pressure;
}

/** What stops next if pressure rises, cheapest rung first. */
export interface LadderEntry {
	owner: Owner;
	rung: 0 | 1 | 2;
	memoryBytes: number;
}

/** The computer's CPU load: the one-minute load average, and how many cores share it. */
export interface LoadReading {
	average: number;
	cores: number;
	at: number;
}

/** From this one-minute load per core up, unattended work waits. */
export const LOAD_HOLD_PER_CORE = 2;
/** A hold for load lasts until the one-minute load per core falls under this, so it does not flap. */
export const LOAD_RELEASE_PER_CORE = 1.5;

/** Work that waits to start while the dashboard holds it: a routine's queued run, a scheduled send whose time came, or a new session memory has no room for. */
export interface WaitingWork {
	kind: "routine" | "start" | "message" | "continue" | "session";
	/** The routine's name, the new session's folder, the message's first line, or the provider whose limit or fault the continue follows. */
	label: string;
	/** When it was due to start. */
	since: number;
}

/** Everything `GET /api/resources` answers. */
export interface ResourcesView {
	reading: MemoryReading | null;
	/** The last load reading; `null` before the first sample. */
	load: LoadReading | null;
	footprints: Footprint[];
	ladder: LadderEntry[];
	stops: AutoStop[];
	/** Why unattended work waits now, memory pressure or load; `null` when it may start. */
	holds: string | null;
	/** The unattended work that waits, oldest first; empty while nothing holds it. */
	waiting: WaitingWork[];
	/** The heavy commands `heavy.py` runs or queues on this computer, whoever started them. */
	heavy: HeavyQueue;
}

/** A heavy command that holds one of `heavy.py`'s slots. */
export interface HeavyRun {
	pid: number;
	/** The slot it holds, counted from 1. */
	slot: number;
	label: string;
	/** When it took the slot. */
	since: number;
}

/** A heavy command that waits for a slot. */
export interface HeavyWait {
	pid: number;
	label: string;
	since: number;
	/** Why it waits, as `heavy.py` says it on stderr. */
	why: string;
	/** Whether a person waits on it, so it skips the load wait and may take the reserved slot. */
	foreground: boolean;
}

/** `heavy.py`'s slots now: the commands that hold one, by slot, and those that wait, oldest first. */
export interface HeavyQueue {
	running: HeavyRun[];
	waiting: HeavyWait[];
}

/** One minute of history: the reading, the memory each owner class held, and the Jetsam events since the last sample. */
export interface ResourceSample {
	at: number;
	reading: MemoryReading;
	byClass: Record<Owner["kind"], number>;
	jetsam: { at: number; largestProcess: string; killed: number }[];
}
