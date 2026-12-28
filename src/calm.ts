/** Whether this computer is calm and plugged in, which a send scheduled for then waits on. */
import { availableParallelism, loadavg } from "node:os";
import { run } from "./proc";
import { LOAD_RELEASE_PER_CORE, type LoadReading } from "./shared/resources";

/** The computer's one-minute load now; always 0 on Windows, which keeps none. */
export function readLoad(): LoadReading {
	const [average = 0] = loadavg();
	return { average, cores: availableParallelism(), at: Date.now() };
}

/** Whether `load` is under the limit that lets work held for load start again, the one `heavy.py` starts a job under. */
export const isCalmLoad = ({ average, cores }: Pick<LoadReading, "average" | "cores">): boolean => average < LOAD_RELEASE_PER_CORE * cores;

/** Whether the output of `pmset -g batt` shows the Mac running on its battery. */
export const isOnBattery = (batt: string): boolean => /^Now drawing from 'Battery Power'/m.test(batt);

/** Whether the load is low and the Mac is on power; off macOS, or when `pmset` cannot tell, the load alone decides. */
export async function calmAndPluggedIn(): Promise<boolean> {
	if (!isCalmLoad(readLoad())) return false;
	if (process.platform !== "darwin") return true;
	const batt = await run(["pmset", "-g", "batt"], { timeoutMs: 5000 }).catch(() => null);
	return batt === null || batt.code !== 0 || !isOnBattery(batt.stdout);
}
