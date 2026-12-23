/**
 * Builds a smoke fixture from the live setup without writing to it: each workspace's project memory and GitHub remote in
 * a bare-bones repository of its own, its open pull requests as the dashboard lists them, and one past session per
 * workspace, copied read-only..
 */
import { chmodSync, cpSync, existsSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";

const USAGE = "Usage: bun scripts/smoke-fixture.ts [--out <dir, default tmp/smoke-fixture>] [--workspace <dir>]... [--session <file.jsonl>]...";

const HOME = homedir();
const DEFAULT_WORKSPACES = [join(HOME, "code", "omp-agents"), join(HOME, "code", "yampa")];
/** A session file written to within this long may still be running, so it is not a past session yet. */
const QUIET_MS = 30 * 60_000;
/** Big enough to hold real work, small enough to load in a smoke run. */
const MIN_BYTES = 100_000;
const MAX_BYTES = 3_000_000;
const READ_ONLY = 0o444;

interface FixtureSession {
	source: string;
	fixture: string;
	id: string;
	title: string | null;
	cwd: string;
	bytes: number;
}

interface FixtureWorkspace {
	source: string;
	fixture: string;
	origin: string | null;
	memories: number;
	pullRequests: number | null;
	error?: string;
}

export interface Manifest {
	createdAt: string;
	workspaces: FixtureWorkspace[];
	sessions: FixtureSession[];
}

/** omp's session directory for `cwd`: its path under the home directory with each separator, `/` or Windows's `\`, as `-`. */
export const sessionDirOf = (sessionsRoot: string, cwd: string): string => join(sessionsRoot, `-${relative(HOME, cwd).replaceAll(sep, "-")}`);

/** The newest session file in `dir` between the size bounds that nothing wrote to for {@link QUIET_MS}; `null` when none. */
export function pickPastSession(dir: string, now = Date.now()): string | null {
	if (!existsSync(dir)) return null;
	const names = readdirSync(dir)
		.filter(name => name.endsWith(".jsonl"))
		.sort()
		.reverse();
	for (const name of names) {
		const file = join(dir, name);
		const { size, mtimeMs } = statSync(file);
		if (size >= MIN_BYTES && size <= MAX_BYTES && now - mtimeMs >= QUIET_MS) return file;
	}
	return null;
}

/** The id, cwd, and title a session file's first lines name. */
export function sessionHeader(file: string): { id: string; cwd: string; title: string | null } {
	const head = Buffer.alloc(64 * 1024);
	const fd = openSync(file, "r");
	const read = readSync(fd, head, 0, head.length, 0);
	let title: string | null = null;
	for (const line of head.subarray(0, read).toString("utf8").split("\n").slice(0, 4)) {
		const entry = JSON.parse(line) as { type?: string; title?: string; id?: string; cwd?: string };
		if (entry.type === "title" && typeof entry.title === "string") title = entry.title;
		if (entry.type === "session" && typeof entry.id === "string" && typeof entry.cwd === "string") return { id: entry.id, cwd: entry.cwd, title };
	}
	throw new Error(`${file} names no session in its first lines.`);
}

function git(args: string[]): string {
	const result = Bun.spawnSync(["git", ...args], { stderr: "pipe" });
	if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString().trim()}`);
	return result.stdout.toString().trim();
}

const originOf = (dir: string): string | null => {
	const result = Bun.spawnSync(["git", "-C", dir, "remote", "get-url", "origin"]);
	return result.exitCode === 0 ? result.stdout.toString().trim() : null;
};

const writeReadOnly = (file: string, value: unknown): void => {
	writeFileSync(file, `${JSON.stringify(value, null, "\t")}\n`);
	chmodSync(file, READ_ONLY);
};

async function main(): Promise<void> {
	const { values } = parseArgs({
		options: { out: { type: "string" }, workspace: { type: "string", multiple: true }, session: { type: "string", multiple: true }, help: { type: "boolean" } },
	});
	if (values.help) return console.log(USAGE);
	const out = resolve(values.out ?? join(import.meta.dir, "..", "tmp", "smoke-fixture"));
	// A computer may lack a default workspace; one named with `--workspace` must exist.
	const workspaces = values.workspace?.map(dir => resolve(dir)) ?? DEFAULT_WORKSPACES.filter(dir => existsSync(dir));
	const liveConfig = process.env.XDG_CONFIG_HOME || join(HOME, ".config");
	const agentDir = process.env.PI_CODING_AGENT_DIR || join(HOME, ".omp", "agent");
	const sessionsRoot = join(agentDir, "sessions");

	rmSync(out, { recursive: true, force: true });
	const config = join(out, "config");
	const sessionsOut = join(out, "agent", "sessions");
	mkdirSync(join(config, "omp-agents"), { recursive: true });
	mkdirSync(join(out, "data"), { recursive: true });

	// Whatever the dashboard's modules write, such as GitHub's quota, lands in the fixture; gh keeps the user's sign-in.
	// Imported after the environment changes, since `src/paths.ts` reads XDG_CONFIG_HOME once, when it loads.
	process.env.GH_CONFIG_DIR ||= join(liveConfig, "gh");
	process.env.XDG_CONFIG_HOME = config;
	process.env.XDG_DATA_HOME = join(out, "data");
	const { loadPullRequests } = await import("../src/pull-requests");
	const { memoryTip, readMemory } = await import("../templates/omp/agent/extensions/project-memory/memory");

	const fixtures: FixtureWorkspace[] = workspaces.map(source => {
		const fixture = join(out, "repos", basename(source));
		git(["init", "-q", fixture]);
		if (git(["ls-remote", source, "refs/omp/memory"]).trim()) git(["-C", fixture, "fetch", "-q", "--no-tags", source, "+refs/omp/memory:refs/omp/memory"]);
		const origin = originOf(source);
		if (origin) git(["-C", fixture, "remote", "add", "origin", origin]);
		const commonDir = join(fixture, ".git");
		const memories = Object.keys(readMemory(commonDir, memoryTip(commonDir)).memories).length;
		return { source, fixture, origin, memories, pullRequests: null };
	});
	writeFileSync(join(config, "omp-agents", "workspaces.json"), `${JSON.stringify({ added: fixtures.map(w => w.fixture), hidden: [] }, null, "\t")}\n`);

	const list = await loadPullRequests(
		fixtures.map(w => w.fixture),
		true,
	);
	for (const repo of list.repos) {
		for (const cwd of repo.cwds) {
			const workspace = fixtures.find(w => w.fixture === cwd);
			if (!workspace) continue;
			if ("pullRequests" in repo) workspace.pullRequests = repo.pullRequests.length;
			else workspace.error = repo.error;
		}
	}
	writeReadOnly(join(out, "pull-requests.json"), list);

	const sources = values.session?.map(file => resolve(file)) ?? workspaces.map(cwd => pickPastSession(sessionDirOf(sessionsRoot, cwd)) ?? cwd);
	const sessions = sources.map((source): FixtureSession => {
		if (!source.endsWith(".jsonl")) throw new Error(`No past session in ${sessionDirOf(sessionsRoot, source)} between ${MIN_BYTES} and ${MAX_BYTES} bytes.`);
		const header = sessionHeader(source);
		const dir = sessionDirOf(sessionsOut, header.cwd);
		mkdirSync(dir, { recursive: true });
		const fixture = join(dir, basename(source));
		// A session in a fixture workspace runs in its fixture repository, so the page lists each workspace once.
		const repo = fixtures.find(w => w.source === header.cwd)?.fixture;
		const text = readFileSync(source, "utf8");
		writeFileSync(fixture, repo ? text.replaceAll(`"cwd":${JSON.stringify(header.cwd)}`, `"cwd":${JSON.stringify(repo)}`) : text);
		chmodSync(fixture, READ_ONLY);
		if (repo) header.cwd = repo;
		// omp keeps a session's artifacts in a directory named after its file.
		const artifacts = source.slice(0, -".jsonl".length);
		if (existsSync(artifacts)) cpSync(artifacts, fixture.slice(0, -".jsonl".length), { recursive: true });
		return { source, fixture, ...header, bytes: statSync(source).size };
	});

	// The rest of omp's directory is the user's own, linked, so sessions a smoke server starts keep their models and sign-ins.
	// Windows refuses file symlinks without admin rights: directories become junctions there, files hard links.
	for (const name of readdirSync(agentDir)) {
		if (name === "sessions") continue;
		const from = join(agentDir, name);
		const to = join(out, "agent", name);
		if (process.platform !== "win32") symlinkSync(from, to);
		else if (statSync(from).isDirectory()) symlinkSync(from, to, "junction");
		else linkSync(from, to);
	}

	const manifest: Manifest = { createdAt: new Date().toISOString(), workspaces: fixtures, sessions };
	writeReadOnly(join(out, "manifest.json"), manifest);
	for (const w of fixtures) console.log(`${basename(w.source)}: ${w.memories} memories, ${w.pullRequests === null ? `no pull requests (${w.error ?? "no GitHub remote"})` : `${w.pullRequests} open pull requests`}`);
	for (const s of sessions) console.log(`${basename(s.cwd)} session ${s.id}: ${s.title ?? "untitled"}, ${s.bytes} bytes`);
	console.log(out);
}

if (import.meta.main) await main();
