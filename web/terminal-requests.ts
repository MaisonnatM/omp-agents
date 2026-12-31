/** Asks for a new shell in the terminal panel from elsewhere on the page, as the details sidebar's **New terminal** and a command block's **Run** do. */

/** Where a new shell starts, and the command it runs first, if any. */
export interface TerminalStart {
	cwd: string;
	command?: string;
}

type Listener = (start: TerminalStart | null) => void;

const listeners = new Set<Listener>();

/** Opens the terminal panel on a new shell where the panel starts its own. */
export function requestNewTerminal(): void {
	for (const listener of listeners) listener(null);
}

/** Opens the terminal panel on a new shell in `cwd` that runs `command`. */
export function runInTerminal(cwd: string, command: string): void {
	for (const listener of listeners) listener({ cwd, command });
}

/** Calls `listener` after each request, with `null` for a shell where the panel starts its own, until the returned function stops it. */
export function onNewTerminalRequest(listener: Listener): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}
