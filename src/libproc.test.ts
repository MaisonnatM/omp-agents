import { afterEach, expect, test } from "bun:test";
import { createServer, type Server } from "node:net";
import { loadLibproc } from "./libproc";
import { PS_ARGV, PS_ENV, parsePs, ProcessCensus, readProcessTableWithFootprints } from "./process-census";

const lib = loadLibproc();
const servers: Server[] = [];
afterEach(() => {
	for (const server of servers.splice(0)) server.close();
});

test.skipIf(!lib)("a process reads as ps lists it: parent, group, start, and command", () => {
	const child = Bun.spawn(["sleep", "30"]);
	try {
		// In the time zone this process formats dates in, which bun test sets apart from the environment ps reads.
		const env = { ...process.env, ...PS_ENV, TZ: Intl.DateTimeFormat().resolvedOptions().timeZone };
		const row = parsePs(Bun.spawnSync(PS_ARGV, { env }).stdout.toString()).get(child.pid)!;
		expect(lib!.identity(child.pid)).toEqual({ ppid: row.ppid, pgid: row.pgid, started: row.started });
		expect(lib!.command(child.pid)).toBe("sleep 30");
		expect(lib!.childPids(process.pid)).toContain(child.pid);
	} finally {
		child.kill("SIGKILL");
	}
});

test.skipIf(!lib)("a process's working directory and listening port read without lsof", async () => {
	const server = createServer();
	servers.push(server);
	await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
	const port = (server.address() as { port: number }).port;
	expect(lib!.listeningPorts(process.pid)).toContain(port);
	expect(lib!.cwd(process.pid)).toBe(process.cwd());
	expect(lib!.identity(2 ** 30)).toBeNull();
});

test.skipIf(!lib)("the table with footprints lists this process with its memory and command", async () => {
	const table = await readProcessTableWithFootprints();
	const self = table?.get(process.pid);
	expect(self?.footprintKb).toBeGreaterThan(0);
	expect(self?.command).toContain(process.argv0.split("/").pop()!);
});

test.skipIf(!lib)("the census notes a job omp started, without ps, and reaps it once omp is gone", async () => {
	// A root that starts a job in a process group of its own, as omp's bash tool does, and prints its pid.
	const root = Bun.spawn([process.execPath, "-e", 'const job = Bun.spawn(["sleep", "600"], { detached: true }); console.log(job.pid); await Bun.sleep(600_000);'], { stdout: "pipe" });
	const job = Number(new TextDecoder().decode((await root.stdout.getReader().read()).value));
	const census = new ProcessCensus(root.pid, { everyMs: 60_000, soonMs: 0, graceMs: 60_000 });
	census.note();
	root.kill("SIGKILL");
	await root.exited;
	await census.reap();
	expect(lib!.identity(job)).toBeNull();
});
