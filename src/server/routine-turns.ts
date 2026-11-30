/**
 * The turn the session a routine's run started took on it, read from that session's file: the routine's usage and its
 * daily heartbeat both read it.
 */
import { isObject } from "../json";
import { turnFailureOf } from "../omp/turn-failure";
import type { RunTurn } from "../routine-health";
import { entryTime, tailEntries } from "../session-entries";

/** What `messages`, assistant messages among them, spent: their tokens, input, output, and cache together, and their cost in dollars. */
function usageOf(messages: readonly unknown[]): RunTurn["usage"] {
	let tokens = 0;
	let cost = 0;
	for (const message of messages) {
		if (!isObject(message) || message.role !== "assistant" || !isObject(message.usage)) continue;
		const { usage } = message;
		for (const key of ["input", "output", "cacheRead", "cacheWrite"]) tokens += typeof usage[key] === "number" ? usage[key] : 0;
		cost += isObject(usage.cost) && typeof usage.cost.total === "number" ? usage.cost.total : 0;
	}
	return { tokens, cost };
}

/**
 * The first turn of the session in file `path`, which the run at `at` started: from the run's prompt to the next prompt
 * or the file's end. `null` while `working` says that turn still runs, and when the file is gone or holds no reply yet.
 */
export function sessionRunTurn(path: string | null, at: number, working: boolean): RunTurn | null {
	if (path === null || working) return null;
	const newestFirst: { message: Record<string, unknown>; time: number | null }[] = [];
	try {
		for (const entry of tailEntries(path)) {
			const time = entryTime(entry);
			if (time !== null && time < at) break;
			if (entry.type === "message" && isObject(entry.message)) newestFirst.push({ message: entry.message, time });
		}
	} catch {
		return null;
	}
	const ordered = newestFirst.toReversed();
	const next = ordered.findIndex(({ message }, index) => index > 0 && message.role === "user");
	const turn = next === -1 ? ordered : ordered.slice(0, next);
	if (!turn.some(({ message }) => message.role === "assistant")) return null;
	const messages = turn.map(({ message }) => message);
	const endedAt = turn.findLast(({ time }) => time !== null)?.time ?? at;
	return { failed: turnFailureOf(messages) !== null, ms: endedAt - at, usage: usageOf(messages) };
}
