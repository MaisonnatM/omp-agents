/**
 * How many omp sessions this computer holds before the dashboard lags: samples every session's process tree (its
 * keeper, omp, and the jobs under omp), the dashboard server, and the desktop window's processes for `--duration`
 * seconds, every `--every` seconds, then prints each one's CPU and memory, the totals, the load average and swap, and
 * the capacity.
 *
 *   bun scripts/capacity.ts [--duration 30] [--every 3]
 *
 * A session is a keeper (`src/keeper.ts`) with its tree, or an `omp` started in a terminal with its tree; omp's shared
 * workers (`__omp_worker_`) belong to no session. Memory is the footprint Activity Monitor shows where libproc reads it,
 * else RSS.
 *
 * Capacity, the sessions that fit while input still answers in under 100 ms:
 *
 *   cpuFit = floor((0.7 × cores − otherCores) / sessionCores)
 *   memFit = floor((0.85 × RAM − otherMemory) / sessionMemory)
 *   capacity = min(cpuFit, memFit)
 *
 * - `sessionCores` is the average session's CPU over the run, in cores; `otherCores` is every core the computer kept
 *   busy (`os.cpus()` times, so root's processes such as Spotlight count) minus the sessions', the dashboard included.
 * - 0.7 × cores keeps the run queue below the core count: a runnable thread, the dashboard's or the window's included,
 *   then waits less than one scheduler quantum (about 10 ms) for a core, while a run queue past the core count, a load
 *   average above `cores`, queues the input thread behind every session's burst, the 100 ms lag users see. The 30% left
 *   absorbs bursts, since sessions stream and run tools in step.
 * - `sessionMemory` is the average session's memory; `otherMemory` is the memory in use (wired, active, and
 *   compressed pages; `MemTotal − MemAvailable` on Linux) minus the sessions'. 0.85 × RAM stops short of swapping, whose
 *   page-ins stall any thread for tens of milliseconds.
 * - The busy line uses each session's 90th-percentile sample instead of its average: the sessions that fit when all
 *   of them run tools at once.
 */
import { spawnSync } from "bun";
import { readFileSync } from "node:fs";
import { cpus, loadavg, totalmem } from "node:os";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import { loadLibproc } from "../src/libproc";
import { descendants, OMP_WORKER_PREFIX, type ProcessRow, type ProcessTable, readProcessTableWithFootprints } from "../src/process-census";

const CPU_HEADROOM = 0.7;
const MEMORY_HEADROOM = 0.85;

const { values } = parseArgs({ options: { duration: { type: "string", default: "30" }, every: { type: "string", default: "3" } } });
const durationS = Number(values.duration);
const everyS = Number(values.every);
if (!(durationS > 0 && everyS > 0)) throw new Error("--duration and --every take a number of seconds above 0");

/** One process tree's samples: CPU in percent of one core, memory in KB. */
interface Tree {
	label: string;
	cpu: number[];
	rssKb: number[];
	memoryKb: number[];
}

const KEEPER = "src/keeper.ts";
const SERVER = "src/server.ts";
const DESKTOP = "omp agents.app/";

// The desktop app's path holds "omp agents.app", whose first word is ".../omp" too.
const isOmp = (row: ProcessRow): boolean =>
	basename(row.command.split(" ")[0] ?? "") === "omp" && !row.command.includes(OMP_WORKER_PREFIX) && !row.command.includes(DESKTOP);

/** Whether `pid` has an ancestor `matches` accepts. */
function under(table: ProcessTable, pid: number, matches: (row: ProcessRow) => boolean): boolean {
	for (let row = table.get(table.get(pid)?.ppid ?? 0); row && row.pid > 1; row = table.get(row.ppid)) if (matches(row)) return true;
	return false;
}

const lib = loadLibproc();
const labels = new Map<number, string>();
/** A session's name: its omp's working directory, read once. */
function sessionLabel(root: number, table: ProcessTable): string {
	const known = labels.get(root);
	if (known) return known;
	const omp = isOmp(table.get(root) as ProcessRow) ? root : [...table.values()].find(row => row.ppid === root && isOmp(row))?.pid;
	const cwd = omp === undefined ? null : lib?.cwd(omp);
	const label = `${cwd ? basename(cwd) : "?"} (${root})`;
	labels.set(root, label);
	return label;
}

/** The pids of each group in `table`: every session and every dashboard server by its root, the desktop window's renderers, and the rest of the desktop app. */
function classify(table: ProcessTable): { sessions: Map<number, number[]>; servers: Map<number, number[]>; renderer: number[]; desktop: number[] } {
	const sessions = new Map<number, number[]>();
	const servers = new Map<number, number[]>();
	const renderer: number[] = [];
	const desktop: number[] = [];
	for (const row of table.values()) {
		const keeper = row.command.includes(KEEPER);
		if (keeper || (isOmp(row) && !under(table, row.pid, other => other.command.includes(KEEPER) || isOmp(other)))) {
			sessions.set(row.pid, [row.pid, ...descendants(table, row.pid).keys()]);
		} else if (row.command.includes(SERVER)) {
			servers.set(row.pid, [row.pid, ...[...descendants(table, row.pid).keys()].filter(pid => !table.get(pid)?.command.includes(KEEPER))]);
		} else if (row.command.includes(DESKTOP)) {
			(row.command.includes("--type=renderer") ? renderer : desktop).push(row.pid);
		}
	}
	return { sessions, servers, renderer, desktop };
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const mean = (values: readonly number[]): number => (values.length ? sum(values) / values.length : 0);
function percentile(values: readonly number[], p: number): number {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] ?? 0;
}

function addSample(trees: Map<string, Tree>, key: string, label: string, table: ProcessTable, pids: readonly number[]): void {
	const rows = pids.map(pid => table.get(pid)).filter(row => row !== undefined);
	let tree = trees.get(key);
	if (!tree) trees.set(key, (tree = { label, cpu: [], rssKb: [], memoryKb: [] }));
	tree.cpu.push(sum(rows.map(row => row.cpuPercent)));
	tree.rssKb.push(sum(rows.map(row => row.rssKb)));
	tree.memoryKb.push(sum(rows.map(row => row.footprintKb ?? row.rssKb)));
}

/** Busy and total CPU time of every core so far, in ms. */
function cpuTimes(): { busy: number; total: number } {
	let busy = 0;
	let total = 0;
	for (const { times } of cpus()) {
		const all = times.user + times.nice + times.sys + times.idle + times.irq;
		total += all;
		busy += all - times.idle;
	}
	return { busy, total };
}

/** Swap in use and its size, in MB. */
function swap(): { usedMb: number; totalMb: number } {
	if (process.platform === "darwin") {
		const text = spawnSync(["sysctl", "-n", "vm.swapusage"]).stdout.toString();
		const mb = (name: string) => Number(new RegExp(`${name} = ([\\d.]+)M`).exec(text)?.[1] ?? 0);
		return { usedMb: mb("used"), totalMb: mb("total") };
	}
	const info = readFileSync("/proc/meminfo", "utf8");
	const kb = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+)`, "m").exec(info)?.[1] ?? 0);
	return { usedMb: (kb("SwapTotal") - kb("SwapFree")) / 1024, totalMb: kb("SwapTotal") / 1024 };
}

/** Memory in use, in KB: wired, active, and compressed pages on macOS, `MemTotal − MemAvailable` on Linux. */
function memoryInUseKb(): number {
	if (process.platform === "darwin") {
		const text = spawnSync(["vm_stat"]).stdout.toString();
		const pageKb = Number(/page size of (\d+) bytes/.exec(text)?.[1] ?? 16384) / 1024;
		const pages = (name: string) => Number(new RegExp(`${name}:\\s+(\\d+)`).exec(text)?.[1] ?? 0);
		return (pages("Pages wired down") + pages("Pages active") + pages("Pages occupied by compressor")) * pageKb;
	}
	const info = readFileSync("/proc/meminfo", "utf8");
	const kb = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+)`, "m").exec(info)?.[1] ?? 0);
	return kb("MemTotal") - kb("MemAvailable");
}

const trees = new Map<string, Tree>();
const loads: number[] = [];
const swaps: number[] = [];
const memoryInUse: number[] = [];

// The first table only sets the CPU baseline each process's next `cpuPercent` measures from.
await readProcessTableWithFootprints();
const startCpu = cpuTimes();
const samples = Math.max(1, Math.round(durationS / everyS));
process.stderr.write(`Sampling ${samples} times, every ${everyS} s…\n`);
for (let i = 0; i < samples; i++) {
	await Bun.sleep(everyS * 1000);
	const table = await readProcessTableWithFootprints();
	if (!table) throw new Error("Could not read the process table");
	const { sessions, servers, renderer, desktop } = classify(table);
	for (const [root, pids] of sessions) addSample(trees, `session:${root}`, sessionLabel(root, table), table, pids);
	// The desktop app's own server, or a smoke server another checkout runs.
	for (const [root, pids] of servers) {
		const label = `dashboard server${under(table, root, row => row.command.includes(DESKTOP)) ? ", desktop" : ""} (${root})`;
		addSample(trees, `server:${root}`, label, table, pids);
	}
	addSample(trees, "renderer", "window renderers", table, renderer);
	addSample(trees, "desktop", "desktop app, other", table, desktop);
	loads.push(loadavg()[0] ?? 0);
	swaps.push(swap().usedMb);
	memoryInUse.push(memoryInUseKb());
}
const endCpu = cpuTimes();

const cores = cpus().length;
const ramKb = totalmem() / 1024;
const busyCores = ((endCpu.busy - startCpu.busy) / (endCpu.total - startCpu.total)) * cores;
const sessions = [...trees.entries()].filter(([key]) => key.startsWith("session:")).map(([, tree]) => tree);
const fixed = [...trees.entries()].filter(([key]) => !key.startsWith("session:")).map(([, tree]) => tree);

const mb = (kb: number): string => (kb / 1024).toFixed(0).padStart(7);
const pct = (value: number): string => value.toFixed(1).padStart(7);
const line = (label: string, tree: Tree): string =>
	`${label.padEnd(34)}${pct(mean(tree.cpu))}${pct(percentile(tree.cpu, 0.9))}${mb(mean(tree.rssKb))}${mb(mean(tree.memoryKb))}${String(tree.cpu.length).padStart(8)}`;

console.log(`${"".padEnd(34)}${"CPU%".padStart(7)}${"p90".padStart(7)}${"RSS MB".padStart(7)}${"mem MB".padStart(7)}${"samples".padStart(8)}`);
for (const tree of sessions.sort((a, b) => mean(b.cpu) - mean(a.cpu))) console.log(line(tree.label, tree));
for (const tree of fixed) console.log(line(tree.label, tree));

// A session sampled only part of the run counts for the samples it has.
const sessionCpu = sum(sessions.map(tree => sum(tree.cpu))) / samples / 100;
const sessionMemoryKb = sum(sessions.map(tree => sum(tree.memoryKb))) / samples;
const sessionCount = sum(sessions.map(tree => tree.cpu.length)) / samples;
const dashboardCpu = sum(fixed.map(tree => mean(tree.cpu))) / 100;
console.log(
	`\nsessions ${sessionCount.toFixed(1)}: CPU ${sessionCpu.toFixed(2)} cores, memory ${(sessionMemoryKb / 1024 ** 2).toFixed(2)} GB; dashboard: CPU ${dashboardCpu.toFixed(2)} cores, memory ${(sum(fixed.map(tree => mean(tree.memoryKb))) / 1024 ** 2).toFixed(2)} GB`,
);
console.log(`computer: ${busyCores.toFixed(2)} of ${cores} cores busy, memory in use ${(mean(memoryInUse) / 1024 ** 2).toFixed(1)} of ${(ramKb / 1024 ** 2).toFixed(0)} GB`);
console.log(`load average ${mean(loads).toFixed(1)} (max ${Math.max(...loads).toFixed(1)}), swap ${mean(swaps).toFixed(0)} MB (max ${Math.max(...swaps).toFixed(0)})`);

if (sessionCount === 0) {
	console.log("capacity: no session ran, so no per-session cost to divide by");
} else {
	const perSessionCores = sessionCpu / sessionCount;
	const perSessionKb = sessionMemoryKb / sessionCount;
	// A short run's p90 can fall under the mean, and a busy session never costs less than it does on average.
	const busyPerSessionCores = Math.max(perSessionCores, mean(sessions.map(tree => percentile(tree.cpu, 0.9))) / 100);
	const otherCores = Math.max(0, busyCores - sessionCpu);
	const otherKb = Math.max(0, mean(memoryInUse) - sessionMemoryKb);
	const howMany = (budget: number, each: number): number => (each > 0 ? Math.max(0, Math.floor(budget / each)) : Number.POSITIVE_INFINITY);
	const cpuFit = howMany(CPU_HEADROOM * cores - otherCores, perSessionCores);
	const busyCpuFit = howMany(CPU_HEADROOM * cores - otherCores, busyPerSessionCores);
	const memFit = howMany(MEMORY_HEADROOM * ramKb - otherKb, perSessionKb);
	console.log(
		`per session: ${(perSessionCores * 100).toFixed(1)}% CPU (p90 ${(busyPerSessionCores * 100).toFixed(1)}%), ${(perSessionKb / 1024).toFixed(0)} MB; everything else: ${otherCores.toFixed(2)} cores, ${(otherKb / 1024 ** 2).toFixed(1)} GB`,
	);
	console.log(`capacity: ${Math.min(cpuFit, memFit)} sessions (CPU fits ${cpuFit}, memory fits ${memFit}); all busy at once: ${Math.min(busyCpuFit, memFit)}`);
}
