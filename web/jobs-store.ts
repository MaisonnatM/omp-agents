/**
 * Each live session's background jobs by instance id, which the Overview tab's Jobs section and the sidebar's session rows read.
 * A store outside the page's state, so a jobs message renders only the rows whose session's jobs changed, not the whole page.
 */
import { keyedStore } from "./keyed-store";
import type { BackgroundJob } from "../src/shared/jobs";

const NO_JOBS: readonly BackgroundJob[] = [];

const jobs = keyedStore<readonly BackgroundJob[]>(NO_JOBS);

/** Take a jobs message: a session whose jobs read the same keeps its list, and one the message leaves out has none. */
export function setJobs(next: Readonly<Record<string, readonly BackgroundJob[]>>): void {
	for (const instanceId of [...jobs.keys()]) if (!(instanceId in next)) jobs.set(instanceId, NO_JOBS);
	for (const [instanceId, list] of Object.entries(next)) {
		if (JSON.stringify(jobs.get(instanceId)) !== JSON.stringify(list)) jobs.set(instanceId, list.length === 0 ? NO_JOBS : list);
	}
}

/** Session `instanceId`'s background jobs, rendering again only when they change. */
export const useJobs = (instanceId: string): readonly BackgroundJob[] => jobs.use(instanceId);

const runningCount = (list: readonly BackgroundJob[]): number => list.filter(job => job.state === "running").length;

/** How many of session `instanceId`'s background jobs run, rendering again only when that count changes. */
export const useRunningJobs = (instanceId: string): number => jobs.useSelect(instanceId, runningCount);

/** The jobs session `instanceId` has now, for a test. */
export const jobsOf = (instanceId: string): readonly BackgroundJob[] => jobs.get(instanceId);
