/**
 * omp-stats' live ingest on its own thread: parsing transcripts and writing `~/.omp/stats.db` took the server's main
 * thread for seconds at a time. It posts each sync status to the server; `src/omp/stats.ts` starts and stops it.
 */
import { dirname, join } from "node:path";
import { ompVersion, packageDir } from "./install";
import type { StatsLiveModule } from "./module-types/stats";

declare const self: Worker;

// The omp install is only known at runtime, as in `modules.ts`; this thread loads only the live ingest, not that whole list.
const { statsLive } = (await import(join(dirname(packageDir), "omp-stats", "src", "live.ts"))) as Partial<StatsLiveModule>;
if (typeof statsLive !== "function") throw new Error(`omp ${ompVersion} does not export statsLive (a function) from omp-stats/src/live.ts`);
const live = statsLive();
live.subscribe(({ sync }) => self.postMessage(sync));
live.start();
