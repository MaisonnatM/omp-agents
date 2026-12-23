/** The omp installation this process loaded its modules from, and the command that runs the omp installed now. */
import { resolveOmp } from "./resolve";

const installed = resolveOmp();
export const packageDir: string = installed.packageDir;
export const ompVersion: string = installed.version;
/** The command that runs omp's CLI, looked up on each call: a reinstall of omp while the server runs can delete the binary found before. */
export const ompCommand = (): string[] => resolveOmp().command;
