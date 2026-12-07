/**
 * `heavy.py`'s slots as its directory shows them: a `slot-<n>` file names the last command that took slot n + 1, and
 * a `wait-<pid>` file holds a command that waits. A file whose process ended is stale: a slot file stays after its
 * command ends, and a waiter killed by a signal leaves its file.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { HeavyQueue, HeavyRun, HeavyWait } from "../shared/resources";

const SLOT = /^slot-(\d+)$/;
const WAIT = /^wait-(\d+)$/;
const HOLDER = /^pid (\d+): (.*)$/s;

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		return (err as NodeJS.ErrnoException).code === "EPERM";
	}
}

function waiter(path: string, pid: number): HeavyWait | null {
	const record: unknown = JSON.parse(readFileSync(path, "utf8"));
	if (typeof record !== "object" || record === null) return null;
	const { label, since, why, foreground } = record as Record<string, unknown>;
	if (typeof label !== "string" || typeof since !== "number" || typeof why !== "string") return null;
	return { pid, label, since, why, foreground: foreground === true };
}

/** The live commands in `dir`; empty when it does not exist yet. */
export function readHeavyQueue(dir: string): HeavyQueue {
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return { running: [], waiting: [] };
	}
	const running: HeavyRun[] = [];
	const waiting: HeavyWait[] = [];
	for (const name of names) {
		const path = join(dir, name);
		try {
			const slot = SLOT.exec(name);
			if (slot) {
				const holder = HOLDER.exec(readFileSync(path, "utf8").trim());
				const pid = Number(holder?.[1]);
				if (holder && alive(pid)) running.push({ pid, slot: Number(slot[1]) + 1, label: holder[2] ?? "", since: statSync(path).mtimeMs });
				continue;
			}
			const wait = WAIT.exec(name);
			const pid = Number(wait?.[1]);
			if (wait && alive(pid)) {
				const entry = waiter(path, pid);
				if (entry) waiting.push(entry);
			}
		} catch {
			// The command took a slot or stopped waiting between the listing and the read.
		}
	}
	return { running: running.toSorted((a, b) => a.slot - b.slot), waiting: waiting.toSorted((a, b) => a.since - b.since) };
}
