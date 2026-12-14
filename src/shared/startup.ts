/** Only unresolved omp installations use this exit code. Other startup failures keep their diagnostics. */
export const OMP_MISSING_EXIT = 79;
export const OMP_INSTALL_COMMAND = "bun install -g @oh-my-pi/pi-coding-agent";
/** The URL scheme the desktop app registers: `omp-agents://127.0.0.1:<port>/#…` opens that page in the app, as a browser tab's signed-out page asks. */
export const APP_SCHEME = "omp-agents";

export class OmpMissing extends Error {}
