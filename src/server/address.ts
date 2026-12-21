/**
 * Where the server listens and how it says so. The desktop shell (desktop/main.ts) imports this too, so it finds the
 * server the same way the server places itself; it must stay free of Bun APIs.
 */

export const HOSTNAME = "127.0.0.1";

/** `PORT`, else 4317. */
export const portFromEnv = (): number => Number(process.env.PORT ?? 4317);

/** The address the page is served at. */
export const originOf = (port: number): string => `http://${HOSTNAME}:${port}`;

/** The `Host` values the server answers to. */
export const dashboardHosts = (port: number): string[] => [`${HOSTNAME}:${port}`, `localhost:${port}`];

/** The line the server prints once it listens, which the desktop shell waits for. */
export const listeningLine = (port: number, ompVersion: string): string => `omp-agents (omp v${ompVersion}) on ${originOf(port)}`;

/** Whether `line` is {@link listeningLine} for `port`, whatever omp version the server runs. */
export const isListeningLine = (line: string, port: number): boolean =>
	line.startsWith("omp-agents (omp v") && line.endsWith(` on ${originOf(port)}`);

/** The line the server prints as it runs itself again in place, after which the desktop shell waits for {@link listeningLine} anew. */
export const restartingLine = (port: number): string => `omp-agents restarting on ${originOf(port)}`;

/** The exit code of a server that printed {@link restartingLine} but cannot run itself again in place, for the desktop shell to start the updated build. */
export const RESTART_EXIT = 75;

/** What a server prints before its error when it printed {@link restartingLine} but could not run itself again, so the build it updated to never ran. */
export const CANNOT_RESTART = "omp-agents: cannot restart: ";

/** Whether `line` is {@link restartingLine} for `port`. */
export const isRestartingLine = (line: string, port: number): boolean => line === restartingLine(port);
