/** Whether this computer is calm and plugged in, which a send scheduled for then waits on, and what its battery holds while a session works. */
import { availableParallelism, loadavg } from "node:os";
import { run } from "./proc";
import { LOAD_RELEASE_PER_CORE, type LoadReading } from "./shared/resources";
import { awaitsSubagents, type RosterHost } from "./shared/sessions";

/** The computer's one-minute load now; always 0 on Windows, which keeps none. */
export function readLoad(): LoadReading {
	const [average = 0] = loadavg();
	return { average, cores: availableParallelism(), at: Date.now() };
}

/** Whether `load` is under the limit that lets work held for load start again, the one `heavy.py` starts a job under. */
export const isCalmLoad = ({ average, cores }: Pick<LoadReading, "average" | "cores">): boolean => average < LOAD_RELEASE_PER_CORE * cores;

/** Whether the output of `pmset -g batt` shows the Mac running on its battery. */
export const isOnBattery = (batt: string): boolean => /^Now drawing from 'Battery Power'/m.test(batt);

/** The percentage left that the output of `pmset -g batt` shows while the Mac runs on its battery; `null` on power, as a Mac without a battery always is. */
export function batteryLeft(batt: string): number | null {
	const percent = isOnBattery(batt) ? /^ *-InternalBattery.*?\s(\d+)%/m.exec(batt)?.[1] : undefined;
	return percent === undefined ? null : Number(percent);
}

/** What `pmset -g batt` prints; rejects when it fails. */
async function readPower(): Promise<string> {
	const { stdout, stderr, code } = await run(["pmset", "-g", "batt"], { timeoutMs: 5000 });
	if (code !== 0) throw new Error(`pmset -g batt exited with ${code}: ${stderr.trim()}`);
	return stdout;
}

const readBatteryLeft = async (): Promise<number | null> => (process.platform === "darwin" ? batteryLeft(await readPower()) : null);

/** The percentage `read` finds left in the battery this Mac runs on while one of `hosts`, or a subagent of it, works; `null`, without a read, while none does. */
export async function batteryWhileWorking(hosts: readonly Pick<RosterHost, "status" | "turnWaits" | "agents">[], read = readBatteryLeft): Promise<number | null> {
	return hosts.some(host => host.status === "working" || awaitsSubagents(host)) ? read() : null;
}

/** Whether the load is low and the Mac is on power; off macOS, or when `pmset` cannot tell, the load alone decides. */
export async function calmAndPluggedIn(): Promise<boolean> {
	if (!isCalmLoad(readLoad())) return false;
	if (process.platform !== "darwin") return true;
	const batt = await readPower().catch(() => null);
	return batt === null || !isOnBattery(batt);
}
