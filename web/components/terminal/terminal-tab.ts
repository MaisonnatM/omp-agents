/** One terminal tab and its lifecycle: how its shell moves from starting through closing to gone. */
import type { TerminalInfo } from "../../../src/shared/terminals";
import type { ProgramStatus } from "../../../src/shared/program-status";
import type { TerminalStart } from "../../terminal-requests";

/**
 * Where a tab's shell is. `starting`: the server has yet to open the new shell. `connected`: the server opened or
 * listed it. `closing`: the tab asked the shell to exit and waits for its socket to close. `disconnected`: the server
 * hung up without the shell exiting, so only removing the tab is left.
 */
export type TerminalTabState =
	| { phase: "starting" }
	| { phase: "connected"; terminal: TerminalInfo }
	| { phase: "closing"; terminal: TerminalInfo | null }
	| { phase: "disconnected"; terminal: TerminalInfo | null };

export interface Tab {
	key: string;
	target: { id: string } | TerminalStart;
	state: TerminalTabState;
	/** The root status a program in the shell reported, until it clears, its shell goes, or you look at a finished one. */
	status: ProgramStatus | null;
}

/** What happens to a tab's shell: its socket reports the shell, the user closes the tab, or its socket closes, after the shell exited or not. */
export type ShellEvent = { t: "opened"; terminal: TerminalInfo } | { t: "close" } | { t: "closed"; exited: boolean };

/**
 * What happens to a tab: a shell event, a program's root status or its reset (`null`), arriving while the tab shows in
 * the open panel (`seen`) or not, or the tab coming to show there.
 */
export type TabEvent = ShellEvent | { t: "status"; status: ProgramStatus | null; seen: boolean } | { t: "seen" };

export const newTab = (start: TerminalStart): Tab => ({ key: crypto.randomUUID(), target: start, state: { phase: "starting" }, status: null });

export const restoredTab = (terminal: TerminalInfo): Tab => ({ key: terminal.id, target: { id: terminal.id }, state: { phase: "connected", terminal }, status: null });

/** The tab's shell, once the server opened or listed it. */
export const tabTerminal = (state: TerminalTabState): TerminalInfo | null => (state.phase === "starting" ? null : state.terminal);

/**
 * Whether closing a tab in `state` must ask its shell to exit. A starting tab's shell may already run, so its close goes
 * through the socket, which retains the request until it connects, like a connected tab's.
 */
export const closeEndsShell = (state: TerminalTabState): boolean => state.phase === "starting" || state.phase === "connected";

/** The tab's state after `event`, or `null` once the tab is gone: its shell exited, or its socket closed after it asked or lost the shell. */
export function nextTabState(state: TerminalTabState, event: ShellEvent): TerminalTabState | null {
	switch (event.t) {
		case "opened":
			if (state.phase === "starting") return { phase: "connected", terminal: event.terminal };
			if (state.phase === "closing") return { phase: "closing", terminal: event.terminal };
			return state;
		case "close":
			if (closeEndsShell(state)) return { phase: "closing", terminal: tabTerminal(state) };
			return state.phase === "disconnected" ? null : state;
		case "closed":
			if (event.exited || state.phase === "closing") return null;
			return { phase: "disconnected", terminal: tabTerminal(state) };
	}
}

/**
 * The tab after `event`, the same object when nothing changed, or `null` once it is gone. A finished program's status
 * reads unread until the tab shows in the open panel, so one arriving there is dropped; the socket closing drops it too.
 */
export function nextTab(tab: Tab, event: TabEvent): Tab | null {
	switch (event.t) {
		case "status": {
			const status = event.seen && event.status?.state === "done" ? null : event.status;
			const current = tab.status;
			const same = status === null || current === null ? status === current : status.state === current.state && status.kind === current.kind && status.progress === current.progress && status.msg === current.msg;
			return same ? tab : { ...tab, status };
		}
		case "seen":
			return tab.status?.state === "done" ? { ...tab, status: null } : tab;
		case "opened":
		case "close":
		case "closed": {
			const state = nextTabState(tab.state, event);
			if (state === null) return null;
			const status = event.t === "closed" ? null : tab.status;
			return state === tab.state && status === tab.status ? tab : { ...tab, state, status };
		}
		default: {
			const unhandled: never = event;
			return unhandled;
		}
	}
}
