/** The statuses programs outside the dashboard's terminals reported, the latest first, as the server's `program-statuses` message last sent them. */
import { useSyncExternalStore } from "react";
import type { ProgramRecord } from "../src/shared/program-status";

let statuses: readonly ProgramRecord[] = [];
const listeners = new Set<() => void>();

/** Take a `program-statuses` message. */
export function setProgramStatuses(list: readonly ProgramRecord[]): void {
	statuses = list;
	for (const notify of listeners) notify();
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

const current = (): readonly ProgramRecord[] => statuses;

/** Every program record the server keeps, rendering again when the list changes. */
export const useProgramStatuses = (): readonly ProgramRecord[] => useSyncExternalStore(subscribe, current, current);
