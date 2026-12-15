/** What this computer's server says of the computer it runs on, which a laptop that paired with it shows in Settings › Machines. */
import { ompVersion } from "../omp/install";
import { run } from "../proc";
import { MACHINE_TOOLS, type MachineFacts, type MachineOs, type MachineTool, type ToolFact } from "../shared/machines";

/** How long a tool's `--version` may run before it counts as absent, so a hung tool never holds the route. */
const VERSION_WAIT_MS = 5_000;
/** How long the facts are kept before a read computes them again, so a page polling them starts no processes. */
const FACTS_TTL_MS = 60_000;

/** The commands each tool may go by, first found first: `python3` is the name most systems give Python 3. */
const COMMANDS: Record<MachineTool, string[]> = { git: ["git"], gh: ["gh"], bun: ["bun"], node: ["node"], python: ["python3", "python"], tailscale: ["tailscale"] };

/** The first dotted version number in `output`, such as `2.47.1` in `git version 2.47.1` or `22.1.0` in `v22.1.0`; `""` when it holds none. */
export const versionIn = (output: string): string => output.match(/\d+(?:\.\d+)+/)?.[0] ?? "";

/**
 * What `command --version` printed, or `null` when it is not on the PATH, fails, or prints nothing: Windows' `python`
 * store stub, which only opens the Microsoft Store, exits non-zero with no output.
 */
async function versionOutput(command: string): Promise<string | null> {
	const bin = Bun.which(command);
	if (!bin) return null;
	const result = await run([bin, "--version"], { timeoutMs: VERSION_WAIT_MS }).catch(() => null);
	const output = result?.code === 0 ? `${result.stdout}\n${result.stderr}`.trim() : "";
	return output || null;
}

async function toolFact(tool: MachineTool): Promise<ToolFact> {
	for (const command of COMMANDS[tool]) {
		const output = await versionOutput(command);
		if (output !== null) return { tool, version: versionIn(output) };
	}
	return { tool, version: null };
}

let cached: { at: number; facts: Promise<MachineFacts> } | null = null;

/** This computer's facts, computed at most once a minute, the tools checked in parallel. */
export function systemFacts(): Promise<MachineFacts> {
	if (cached && Date.now() - cached.at < FACTS_TTL_MS) return cached.facts;
	const os: MachineOs = process.platform === "darwin" ? "mac" : process.platform === "win32" ? "windows" : "linux";
	const facts = Promise.all(MACHINE_TOOLS.map(toolFact)).then(tools => ({ os, ompVersion, tools }));
	cached = { at: Date.now(), facts };
	return facts;
}
