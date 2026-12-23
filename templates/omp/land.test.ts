import { afterAll, afterEach, beforeAll, describe, expect, mock, spyOn, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { until } from "../../src/test-limit";
import { copyRepos } from "../../src/test-repos";
import { bypass } from "./agent/extensions/land/gate";
import { FLOCK_PY, holdLandingQueue, PYTHON, land, program, describe as report } from "./agent/extensions/land/lander";

const dirs: string[] = [];
// Landings wait for the machine's load to fall; this file's number stands in for it, so a busy machine does not hold the tests up.
const loadFile = join(mkdtempSync(join(tmpdir(), "land-load-")), "load");
dirs.push(join(loadFile, ".."));
const setLoad = (load: number) => writeFileSync(loadFile, `${load}\n`);
beforeAll(() => {
	setLoad(0);
	process.env.OMP_HEAVY_LOAD_FILE = loadFile;
});
afterEach(() => mock.restore());
afterAll(() => {
	delete process.env.OMP_HEAVY_LOAD_FILE;
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** `path` quoted for a shell command, so a Windows path keeps its backslashes. */
const quote = (path: string) => `'${path}'`;

const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** A path a check creates a file at to say how far it got. */
function markFile(): string {
	const dir = mkdtempSync(join(tmpdir(), "land-mark-"));
	dirs.push(dir);
	return join(dir, "mark");
}

/** Whether a check made `mark` since this last held. */
const taken = (mark: string) => () => {
	if (!existsSync(mark)) return false;
	rmSync(mark);
	return true;
};

/**
 * Makes each timer of `limit` ms run out once `passed` holds instead of by the clock, so a landing's limit stops a check
 * at the point the test chose, however slowly a busy computer runs it. The checks are real processes, which no fake clock drives.
 */
function runOutWhen(limit: number, passed: () => boolean): void {
	const real = globalThis.setTimeout;
	const timer = (run: () => void, ms?: number, ...rest: []) => (Math.round(ms ?? 0) === limit ? setInterval(() => passed() && run(), 10) : real(run, ms, ...rest));
	spyOn(globalThis, "setTimeout").mockImplementation(timer as unknown as typeof setTimeout);
}

/** The repositories `repo` copies for each config, built once each, and the feature branch's commit. */
const templates = new Map<string, { root: string; tip: string }>();

function template(config: object | null): { root: string; tip: string } {
	const root = mkdtempSync(join(tmpdir(), "land-test-"));
	dirs.push(root);
	const remote = join(root, "remote.git");
	const clone = join(root, "clone");
	execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
	execFileSync("git", ["clone", "-q", remote, clone], { stdio: "ignore" });
	git(clone, "switch", "-q", "-c", "main");
	appendFileSync(join(clone, ".git", "config"), "[user]\n\tname = t\n\temail = t@t\n");
	writeFileSync(join(clone, "a.txt"), "one\n");
	if (config) {
		mkdirSync(join(clone, ".omp"));
		writeFileSync(join(clone, ".omp/land.json"), JSON.stringify(config));
	}
	git(clone, "add", "-A");
	git(clone, "commit", "-qm", "base");
	git(clone, "push", "-q", "origin", "main");
	const feature = join(root, "feature");
	git(clone, "worktree", "add", "-q", "-b", "feature", feature);
	writeFileSync(join(feature, "b.txt"), "feature\n");
	git(feature, "add", "-A");
	git(feature, "commit", "-qm", "feature work");
	return { root, tip: git(feature, "rev-parse", "HEAD") };
}

/** A bare remote, a clone of it on `main`, and a linked worktree on `feature` with one commit. */
function repo(config: object | null) {
	const key = JSON.stringify(config);
	const built = templates.get(key) ?? template(config);
	templates.set(key, built);
	const root = mkdtempSync(join(tmpdir(), "land-test-"));
	dirs.push(root);
	copyRepos(built.root, root);
	return { root, remote: join(root, "remote.git"), clone: join(root, "clone"), feature: join(root, "feature"), tip: built.tip };
}

/** Moves `r`'s feature branch back to `main` and commits only `.omp/land.json` running `checks`, since a branch may not change its landing checks together with code. */
function ownChecks(r: ReturnType<typeof repo>, checks: string[]) {
	git(r.feature, "reset", "-q", "--hard", "main");
	writeFileSync(join(r.feature, ".omp/land.json"), JSON.stringify({ checks }));
	git(r.feature, "commit", "-qam", "checks");
}

describe("land", () => {
	test("pushes a merge commit of the branch on the remote target, records the divergence, and fast-forwards the clean local target", async () => {
		const r = repo({ checks: ["test -f b.txt", ["true", "test -f a.txt"]] });
		const result = await land({ cwd: r.feature, divergence: "None", entries: [] });
		expect(result).toMatchObject({ kind: "landed", checks: ["test -f b.txt", "true", "test -f a.txt"] });
		const remoteMain = git(r.remote, "rev-parse", "main");
		expect(result.kind === "landed" && result.sha).toBe(remoteMain);
		expect(git(r.remote, "rev-parse", "main^2")).toBe(r.tip);
		expect(git(r.remote, "log", "-1", "--format=%B", "main")).toBe("Land feature\n\nDivergence: None");
		expect(git(r.clone, "rev-parse", "main")).toBe(remoteMain);
		expect(git(r.clone, "worktree", "list").split("\n")).toHaveLength(2);
	});

	test.if(process.platform === "darwin")("the checks run at normal priority from a session in the background, whose other commands stay there", async () => {
		const probe = `/usr/bin/perl -e 'print getpriority(4, 0)'`;
		const r = repo({ checks: ["true"] });
		const seen = join(r.root, "seen");
		ownChecks(r, [`${probe} > ${quote(seen)}`]);
		const script = [
			`import { execSync } from "node:child_process";`,
			`import { land } from ${JSON.stringify(join(import.meta.dir, "agent/extensions/land/lander.ts"))};`,
			`const result = await land({ cwd: ${JSON.stringify(r.feature)}, divergence: "None", entries: [] });`,
			`console.log(result.kind, execSync(${JSON.stringify(probe)}, { encoding: "utf8" }));`,
		].join("\n");
		const child = Bun.spawn(["/usr/sbin/taskpolicy", "-b", process.execPath, "-e", script], { env: { ...process.env, OMP_HEAVY_SLOT: "test" }, stdout: "pipe" });
		expect((await new Response(child.stdout).text()).trim()).toBe("landed 1");
		expect(readFileSync(seen, "utf8")).toBe("0");
	});

	test("a check that fails twice keeps the target where it was and returns the check's output", async () => {
		const r = repo({ checks: ["echo broken-on-merge; exit 3"] });
		const before = git(r.remote, "rev-parse", "main");
		const result = await land({ cwd: r.feature, divergence: "None", entries: [] });
		expect(result).toMatchObject({ kind: "failed", command: "echo broken-on-merge; exit 3", why: "it exited with code 3 twice", tail: "broken-on-merge" });
		expect(git(r.remote, "rev-parse", "main")).toBe(before);
	});

	test("a failed test named long before the output ends is still named in the report", async () => {
		const r = repo({ checks: ["printf '(fail) suite > breaks on merge\\n'; i=0; while [ $i -lt 2000 ]; do echo passing output line $i; i=$((i+1)); done; exit 1"] });
		const result = await land({ cwd: r.feature, divergence: "None", entries: [] });
		expect(result).toMatchObject({ kind: "failed", failures: ["(fail) suite > breaks on merge"] });
		expect(result.kind === "failed" && result.tail).not.toContain("(fail)");
		expect(report(result)).toContain("Failing:\n- (fail) suite > breaks on merge");
	});

	test("an error thrown between tests is named with its file, though no (fail) line names it", async () => {
		const r = repo({ checks: ["printf 'a.test.ts:\\n\\n# Unhandled error between tests\\n-----\\n1 | throw x\\nerror: omp answered no version\\n      at f (a.ts:1:1)\\n'; exit 1"] });
		const result = await land({ cwd: r.feature, divergence: "None", entries: [] });
		expect(result).toMatchObject({ kind: "failed", failures: ["Unhandled error in a.test.ts: omp answered no version"] });
	});

	test("a check that passes only when run again lands and is named flaky", async () => {
		const r = repo({ checks: ["[ -f ran ] || { touch ran; exit 1; }"] });
		const result = await land({ cwd: r.feature, divergence: "None", entries: [] });
		expect(result).toMatchObject({ kind: "landed", flaky: ["[ -f ran ] || { touch ran; exit 1; }"] });
	});

	/** A check that prints `output` like a whole bun test run and fails, and exits `alone` when run with one file; `log` lists each run's file, or `whole`. */
	function fakeBun(root: string, output: string, alone: number) {
		const log = join(root, "runs.log");
		writeFileSync(join(root, "output.txt"), output);
		writeFileSync(join(root, "bun.sh"), `if [ $# -eq 0 ]; then echo whole >> ${quote(log)}; cat ${quote(join(root, "output.txt"))}; exit 1; fi\necho "$1" >> ${quote(log)}; exit ${alone}\n`);
		return { command: `sh ${quote(join(root, "bun.sh"))}`, runs: () => readFileSync(log, "utf8").trim().split("\n") };
	}
	const timedOut = "slow.test.ts:\n(fail) waits [20001.00ms]\n  ^ this test timed out after 20000ms.\n\n";
	const summary = (fails: number) => ` 10 pass\n ${fails} fail\nRan ${10 + fails} tests across 3 files. [21.00s]\n`;

	test("a check whose failed tests only ran out of time runs their file alone once, and lands when it passes", async () => {
		const r = repo({ checks: ["true"] });
		const bun = fakeBun(r.root, `bun test v1.4.4 6x PARALLEL\n\n${timedOut}${summary(1)}`, 0);
		ownChecks(r, [bun.command]);
		const result = await land({ cwd: r.feature, divergence: "None", entries: [] });
		expect(result).toMatchObject({ kind: "landed", flaky: [`${bun.command} (slow.test.ts ran out of time, then passed alone)`] });
		expect(bun.runs()).toEqual(["whole", "./slow.test.ts"]);
	});

	test("a file that ran out of time fails the landing when it fails alone too", async () => {
		const r = repo({ checks: ["true"] });
		const bun = fakeBun(r.root, `${timedOut}${summary(1)}`, 1);
		ownChecks(r, [bun.command]);
		const before = git(r.remote, "rev-parse", "main");
		const result = await land({ cwd: r.feature, divergence: "None", entries: [] });
		expect(result).toMatchObject({ kind: "failed", command: `${bun.command} './slow.test.ts'`, why: "its tests ran out of time in the whole run, and it exited with code 1 when run alone" });
		expect(bun.runs()).toEqual(["whole", "./slow.test.ts"]);
		expect(git(r.remote, "rev-parse", "main")).toBe(before);
	});

	test("a timeout next to a real failure runs the whole check again, never a file alone", async () => {
		const r = repo({ checks: ["true"] });
		const bun = fakeBun(r.root, `${timedOut}broken.test.ts:\n(fail) breaks [1.00ms]\n\n${summary(2)}`, 0);
		ownChecks(r, [bun.command]);
		const result = await land({ cwd: r.feature, divergence: "None", entries: [] });
		expect(result).toMatchObject({ kind: "failed", command: bun.command, why: "it exited with code 1 twice" });
		expect(bun.runs()).toEqual(["whole", "whole"]);
	});

	test("a check that falls silent is stopped and fails", async () => {
		// Longer than the test's own limit, so a check left running fails the test.
		const r = repo({ checks: ["sleep 600"] });
		const result = await land({ cwd: r.feature, divergence: "None", entries: [], silenceMs: 200 });
		expect(result).toMatchObject({ kind: "failed", why: "it was stopped: no output for 0.2 s" });
	});

	test.skipIf(process.platform === "win32")("a stopped check takes the processes it started in groups of their own with it", async () => {
		const pidFile = markFile();
		const mark = markFile();
		// It writes its pid once it leads its own group, under another name first so the file never shows empty.
		const orphan = `setpgrp(0,0); open F, ">", "$ARGV[0].new"; print F $$; close F; rename "$ARGV[0].new", $ARGV[0]; open M, ">", $ARGV[1]; close M; exec "sleep", "600"`;
		const r = repo({ checks: [`perl -e '${orphan}' ${quote(pidFile)} ${quote(mark)} & wait`] });
		// The check runs again after its first stop, so each run must reach the mark itself.
		runOutWhen(500, taken(mark));
		const result = await land({ cwd: r.feature, divergence: "None", entries: [], silenceMs: 500 });
		expect(result).toMatchObject({ kind: "failed", why: "it was stopped: no output for 0.5 s" });
		const pid = Number(readFileSync(pidFile, "utf8"));
		// A killed process answers kill(pid, 0) until launchd reaps it, which no event announces.
		await until(() => {
			try {
				process.kill(pid, 0);
				return false;
			} catch {
				return true;
			}
		});
	});

	test("setup may fall silent for longer than a check", async () => {
		const mark = markFile();
		const r = repo({ setup: [`touch ${quote(mark)}; sleep 0.5; rm ${quote(mark)}`], checks: ["true"] });
		// A check's limit runs out while the setup is silent, so it would stop a setup held to it.
		runOutWhen(200, () => existsSync(mark));
		expect(await land({ cwd: r.feature, divergence: "None", entries: [], silenceMs: 200 })).toMatchObject({ kind: "landed" });
	});

	test("setup that falls silent past its own limit is stopped and fails", async () => {
		const r = repo({ setup: ["sleep 30"], checks: ["true"] });
		const result = await land({ cwd: r.feature, divergence: "None", entries: [], silenceMs: 30_000, setupSilenceMs: 200 });
		expect(result).toMatchObject({ kind: "failed", command: "sleep 30", why: "setup was stopped: no output for 0.2 s" });
	});

	test("a check running past the repository's checkMinutes is stopped and fails", async () => {
		const r = repo({ checks: ["while true; do echo tick; sleep 0.05; done"], checkMinutes: 0.005 });
		const result = await land({ cwd: r.feature, divergence: "None", entries: [] });
		expect(result).toMatchObject({ kind: "failed", why: "it was stopped: still running after 0.3 s" });
	});

	describe("on a loaded machine", () => {
		const loaded = 1_000_000;
		afterAll(() => setLoad(0));

		test("the checks wait for the load to fall before they run", async () => {
			const r = repo({ checks: ["true"] });
			setLoad(loaded);
			const steps: string[] = [];
			const progress = (step: string) => {
				steps.push(step);
				if (step.startsWith("Waiting for the machine's load")) setLoad(0);
			};
			expect(await land({ cwd: r.feature, divergence: "None", entries: [], progress })).toMatchObject({ kind: "landed", flaky: [] });
			const waiting = steps.findIndex(step => step.startsWith(`Waiting for the machine's load (${loaded}.0)`) && step.includes("before the checks"));
			expect(waiting).toBeGreaterThan(-1);
			expect(steps.indexOf("The load fell to 0.0")).toBeGreaterThan(waiting);
			expect(steps.indexOf("Running true")).toBeGreaterThan(steps.indexOf("The load fell to 0.0"));
		});

		test("the checks run anyway once the longest wait for the load has passed", async () => {
			const r = repo({ checks: ["true"] });
			setLoad(loaded);
			const steps: string[] = [];
			const result = await land({ cwd: r.feature, divergence: "None", entries: [], idleMs: 300, progress: step => steps.push(step) });
			setLoad(0);
			expect(result).toMatchObject({ kind: "landed" });
			expect(steps).toContain(`The load is still ${loaded}.0 after 0.3 s; going on anyway`);
		});

		test("a check stopped for running too long runs again once the load falls, and lands as flaky when it passes", async () => {
			const mark = markFile();
			const command = `[ -f ran ] || { touch ran; echo ${loaded} > '${loadFile.replaceAll("\\", "/")}'; touch ${quote(mark)}; while true; do echo tick; sleep 0.05; done; }`;
			const r = repo({ checks: [command], checkMinutes: 0.005 });
			runOutWhen(300, taken(mark));
			const steps: string[] = [];
			const progress = (step: string) => {
				steps.push(step);
				if (step.startsWith("Waiting for the machine's load")) setLoad(0);
			};
			const result = await land({ cwd: r.feature, divergence: "None", entries: [], progress });
			expect(result).toMatchObject({ kind: "landed", flaky: [command] });
			const waiting = steps.findIndex(step => step.startsWith(`Waiting for the machine's load (${loaded}.0)`) && step.includes(`before running ${command} again`));
			expect(waiting).toBeGreaterThan(steps.indexOf(`Running ${command}`));
			expect(steps.indexOf(`Running ${command} again after it failed`)).toBeGreaterThan(steps.indexOf("The load fell to 0.0"));
		});
	});

	test.each([
		["a busy machine is named as the likely cause", 1_000_000, "the machine was busy (load 1000000.0)"],
		["a calm machine leaves the cause to the branch", 0, "Fix the cause on your branch"],
	])("when a check runs out of time twice, %s", async (_, load, says) => {
		const mark = markFile();
		const r = repo({ checks: [`echo ${load} > '${loadFile.replaceAll("\\", "/")}'; touch ${quote(mark)}; while true; do echo tick; sleep 0.05; done`], checkMinutes: 0.005 });
		runOutWhen(300, taken(mark));
		const progress = (step: string) => {
			if (step.startsWith("Waiting for the machine's load")) setLoad(0);
		};
		const result = await land({ cwd: r.feature, divergence: "None", entries: [], progress });
		setLoad(0);
		expect(result.kind).toBe("failed");
		expect(report(result)).toContain(says);
	});

	test("a check that fails on a busy machine without running out of time still blames the branch", async () => {
		const r = repo({ checks: [`echo 1000000 > '${loadFile.replaceAll("\\", "/")}'; exit 1`] });
		const result = await land({ cwd: r.feature, divergence: "None", entries: [] });
		setLoad(0);
		expect(report(result)).toContain("Fix the cause on your branch");
	});

	test("a conflict with the target names the conflicting files and pushes nothing", async () => {
		const r = repo({ checks: ["true"] });
		writeFileSync(join(r.clone, "b.txt"), "main\n");
		git(r.clone, "add", "-A");
		git(r.clone, "commit", "-qm", "main side");
		git(r.clone, "push", "-q", "origin", "main");
		const before = git(r.remote, "rev-parse", "main");
		expect(await land({ cwd: r.feature, divergence: "None", entries: [] })).toEqual({ kind: "conflict", paths: ["b.txt"] });
		expect(git(r.remote, "rev-parse", "main")).toBe(before);
	});

	test("a target that moves during the checks lands again on the new tip", async () => {
		const root = mkdtempSync(join(tmpdir(), "land-race-"));
		dirs.push(root);
		const other = join(root, "other");
		const mark = join(root, "raced");
		const r = repo({ checks: ["true"] });
		const [m, o] = [quote(mark), quote(other)];
		const check = `[ -f ${m} ] || { touch ${m}; git clone -q ${quote(r.remote)} ${o} && git -C ${o} -c user.name=t -c user.email=t@t commit -q --allow-empty -m other && git -C ${o} push -q origin HEAD:main; }`;
		ownChecks(r, [check]);
		const result = await land({ cwd: r.feature, divergence: "None", entries: [] });
		expect(result.kind).toBe("landed");
		const otherTip = git(other, "rev-parse", "HEAD");
		expect(result.kind === "landed" && result.base).toBe(otherTip);
		expect(git(r.remote, "rev-parse", "main^1")).toBe(otherTip);
	});

	test("with queue on the target, landings started together run their checks at the same time and both land", async () => {
		const root = mkdtempSync(join(tmpdir(), "land-queue-"));
		dirs.push(root);
		const order = join(root, "order");
		// Each check ends only once both started, so landings that ran them one after the other would hang here.
		const r = repo({ checks: [`echo start >> ${quote(order)}; while [ "$(grep -c start ${quote(order)})" -lt 2 ]; do sleep 0.05; done`], queue: true });
		const second = join(r.root, "second");
		git(r.clone, "worktree", "add", "-q", "-b", "second", second, "main");
		writeFileSync(join(second, "c.txt"), "second\n");
		git(second, "add", "-A");
		git(second, "commit", "-qm", "second work");
		const results = await Promise.all([land({ cwd: r.feature, divergence: "None", entries: [] }), land({ cwd: second, divergence: "None", entries: [] })]);
		expect(results.map(result => result.kind)).toEqual(["landed", "landed"]);
	});

	test("with queue on the target, a branch that conflicts with the target says so without waiting in line", async () => {
		const r = repo({ checks: ["true"], queue: true });
		writeFileSync(join(r.clone, "b.txt"), "main\n");
		git(r.clone, "add", "-A");
		git(r.clone, "commit", "-qm", "main side");
		git(r.clone, "push", "-q", "origin", "main");
		const queue = await holdLandingQueue(r.clone);
		try {
			expect(await land({ cwd: r.feature, divergence: "None", entries: [] })).toEqual({ kind: "conflict", paths: ["b.txt"] });
		} finally {
			queue.release();
		}
	});

	test("with queue on the target, a branch already on the target says so without waiting in line", async () => {
		const r = repo({ checks: ["true"], queue: true });
		git(r.feature, "push", "-q", "origin", "HEAD:main");
		const queue = await holdLandingQueue(r.clone);
		try {
			expect((await land({ cwd: r.feature, divergence: "None", entries: [] })).kind).toBe("nothing");
		} finally {
			queue.release();
		}
	});

	test("with the queue held, a priority landing gets it before the landings that waited longer", async () => {
		const r = repo(null);
		const gate = join(r.clone, ".git", "omp-land-priority.lock");
		const first = await holdLandingQueue(r.clone);
		const order: string[] = [];
		const normals = [1, 2, 3, 4].map(n => holdLandingQueue(r.clone).then(held => (order.push(`normal ${n}`), held)));
		const priority = holdLandingQueue(r.clone, { priority: true }).then(held => (order.push("priority"), held));
		// The gate is taken by a separate python process, which signals nothing this side can await, so poll until an
		// exclusive flock on it fails.
		const probe = `${FLOCK_PY}\ntry:\n    flock(open(sys.argv[1], 'a'), LOCK_EX | LOCK_NB)\nexcept BlockingIOError:\n    sys.exit(1)`;
		await until(() => spawnSync(PYTHON, ["-c", probe, gate]).status === 1);
		first.release();
		const ahead = await priority;
		expect(order).toEqual(["priority"]);
		ahead.release();
		await Promise.all(normals.map(normal => normal.then(held => held.release())));
		expect(order).toHaveLength(5);
	});

	test("refuses a repository without a config and a checkout with uncommitted changes", async () => {
		const bare = repo(null);
		expect((await land({ cwd: bare.feature, divergence: "None", entries: [] })).kind).toBe("refused");
		const r = repo({ checks: ["true"] });
		writeFileSync(join(r.feature, "a.txt"), "changed\n");
		expect(await land({ cwd: r.feature, divergence: "None", entries: [] })).toMatchObject({ kind: "refused", reason: expect.stringContaining("uncommitted") });
	});

	test("nothing lands when the branch is already on the target", async () => {
		const r = repo({ checks: ["true"] });
		expect(await land({ cwd: r.clone, divergence: "None", entries: [] })).toMatchObject({ kind: "nothing", target: "origin/main", branch: "main" });
	});

	describe("a branch changing a UI file", () => {
		const call = (id: string, name: string, input: object) => [
			{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: input }] } },
			{ type: "message", message: { role: "toolResult", toolCallId: id, toolName: name, isError: false } },
		];
		const uiEdit = call("e", "write", { path: "web/settings.tsx", content: "export {};\n" });
		const screenshot = call("s", "read", { path: "tmp/after.png" });
		/** A repository whose feature branch also commits `.omp/ui-paths` matching `web/**` and, with `ui`, a file under `web/`. */
		function uiRepo(ui: boolean) {
			const r = repo({ checks: ["true"] });
			mkdirSync(join(r.feature, "web"));
			writeFileSync(join(r.feature, ".omp/ui-paths"), "web/**\n");
			if (ui) writeFileSync(join(r.feature, "web/settings.tsx"), "export {};\n");
			git(r.feature, "add", "-A");
			git(r.feature, "commit", "-qm", "ui");
			return r;
		}

		test("is refused with no screenshot after its last UI edit, naming the file and how to look, and pushes nothing", async () => {
			const r = uiRepo(true);
			const before = git(r.remote, "rev-parse", "main");
			const result = await land({ cwd: r.feature, divergence: "None", entries: [...screenshot, ...uiEdit] });
			expect(report(result)).toContain("bun scripts/browse.ts <url>");
			expect(result).toMatchObject({ kind: "refused", reason: expect.stringContaining("`web/settings.tsx`") });
			expect(git(r.remote, "rev-parse", "main")).toBe(before);
		});

		test("lands once a screenshot followed its last UI edit", async () => {
			const r = uiRepo(true);
			expect(await land({ cwd: r.feature, divergence: "None", entries: [...uiEdit, ...screenshot] })).toMatchObject({ kind: "landed" });
		});

		test("lands with no screenshot when it changes no UI file", async () => {
			const r = uiRepo(false);
			expect(await land({ cwd: r.feature, divergence: "None", entries: uiEdit })).toMatchObject({ kind: "landed" });
		});

		test("in a linked worktree without .omp/ui-paths follows the main checkout's untracked one, and the worktree's own wins", async () => {
			const r = repo({ checks: ["true"] });
			writeFileSync(join(r.clone, ".omp/ui-paths"), "web/**\n");
			mkdirSync(join(r.clone, ".git/info"), { recursive: true });
			writeFileSync(join(r.clone, ".git/info/exclude"), ".omp/\n");
			mkdirSync(join(r.feature, "web"));
			writeFileSync(join(r.feature, "web/settings.tsx"), "export {};\n");
			git(r.feature, "add", "-A");
			git(r.feature, "commit", "-qm", "ui");
			expect(await land({ cwd: r.feature, divergence: "None", entries: uiEdit })).toMatchObject({ kind: "refused", reason: expect.stringContaining("`web/settings.tsx`") });
			writeFileSync(join(r.feature, ".omp/ui-paths"), "docs/**\n");
			expect(await land({ cwd: r.feature, divergence: "None", entries: uiEdit })).toMatchObject({ kind: "landed" });
		});
	});

	describe("a branch changing what judges it", () => {
		test("is refused when it changes its checks together with code, pushes nothing, and lands the checks alone", async () => {
			const r = repo({ checks: ["true"] });
			const before = git(r.remote, "rev-parse", "main");
			writeFileSync(join(r.feature, ".omp/land.json"), JSON.stringify({ checks: ["true", "test -f a.txt"] }));
			git(r.feature, "commit", "-qam", "checks with the fix");
			const result = await land({ cwd: r.feature, divergence: "None", entries: [] });
			const reason = result.kind === "refused" ? result.reason : "";
			expect(reason).toStartWith("feature may not land: the branch changes `.omp/land.json`");
			expect(reason).toContain("together with `b.txt`");
			expect(git(r.remote, "rev-parse", "main")).toBe(before);
			ownChecks(r, ["true", "test -f a.txt"]);
			expect(await land({ cwd: r.feature, divergence: "None", entries: [] })).toMatchObject({ kind: "landed", checks: ["true", "test -f a.txt"] });
		});

		/** A repository whose feature branch commits `t.test.ts`, then the fix, then a looser `t.test.ts`, with the commit that wrote the test first. */
		function loosenedTest() {
			const r = repo({ checks: ["true"] });
			git(r.feature, "reset", "-q", "--hard", "main");
			writeFileSync(join(r.feature, "t.test.ts"), "expect(parse('')).toEqual([]);\n");
			git(r.feature, "add", "-A");
			git(r.feature, "commit", "-qm", "failing test");
			const approved = git(r.feature, "log", "-1", "--format=%h");
			writeFileSync(join(r.feature, "b.txt"), "fix\n");
			git(r.feature, "add", "-A");
			git(r.feature, "commit", "-qm", "fix");
			writeFileSync(join(r.feature, "t.test.ts"), "expect(parse('')).toBeDefined();\n");
			git(r.feature, "commit", "-qam", "loosen the test");
			return { ...r, approved };
		}
		const contract = { goal: "fix", constraints: [], files_to_change: ["b.txt", "t.test.ts"], test_first: "t.test.ts: an empty input parses to no rows", done_when: ["passes"] };
		const shipState = (data: object) => ({ type: "custom", customType: "omp-ship.state", data });

		test("is refused when it changes the test its ship contract approved, a stopped run's included, and pushes nothing", async () => {
			const r = loosenedTest();
			const before = git(r.remote, "rev-parse", "main");
			const result = await land({ cwd: r.feature, divergence: "None", entries: [shipState({ stage: "implement", contract }), shipState({ stopped: true })] });
			const reason = result.kind === "refused" ? result.reason : "";
			expect(reason).toStartWith("feature may not land: the branch changes `t.test.ts` after the commit that wrote it first");
			expect(reason).toContain(`\`git checkout ${r.approved} -- t.test.ts\``);
			expect(git(r.remote, "rev-parse", "main")).toBe(before);
		});

		test("lands a later branch of the same session that changes the approved test together with code", async () => {
			const r = repo({ checks: ["true"] });
			writeFileSync(join(r.feature, "t.test.ts"), "expect(parse('x')).toEqual(['x']);\n");
			git(r.feature, "add", "-A");
			git(r.feature, "commit", "-qm", "a feature and its test");
			expect(await land({ cwd: r.feature, divergence: "None", entries: [shipState({ stage: "implement", contract })] })).toMatchObject({ kind: "landed" });
		});

		test("lands once the approved test is put back as committed", async () => {
			const r = loosenedTest();
			git(r.feature, "checkout", r.approved, "--", "t.test.ts");
			git(r.feature, "commit", "-qam", "put the test back");
			expect(await land({ cwd: r.feature, divergence: "None", entries: [shipState({ stage: "implement", contract })] })).toMatchObject({ kind: "landed" });
		});
	});
});

describe("land gate", () => {
	const r = repo({ checks: ["true"] });
	const plain = repo(null);
	const blocked = (line: string[], dir: string | null) => bypass(line, dir) !== undefined;

	test("blocks every way a bash command reaches the target", () => {
		expect(blocked(["git", "push", "origin", "main"], r.feature)).toBe(true);
		expect(blocked(["git", "push", "--no-verify", "origin", "feature:refs/heads/main"], r.feature)).toBe(true);
		expect(blocked(["git", "-C", r.feature, "push", "origin", "+HEAD:main"], "/")).toBe(true);
		expect(blocked(["git", "push"], r.clone)).toBe(true);
		expect(blocked(["git", "push", "origin", "HEAD"], r.clone)).toBe(true);
		expect(blocked(["git", "push", "--all"], r.feature)).toBe(true);
		expect(blocked(["git", "merge", "feature"], r.clone)).toBe(true);
		expect(blocked(["git", "pull", ".", "feature"], r.clone)).toBe(true);
		expect(blocked(["git", "pull", "origin", "feature"], r.clone)).toBe(true);
		expect(blocked(["git", "reset", "--hard", "feature"], r.clone)).toBe(true);
		expect(blocked(["git", "rebase", "feature"], r.clone)).toBe(true);
		expect(blocked(["git", "reset", "--hard", r.tip], r.clone)).toBe(true);
		expect(blocked(["git", "rebase", "feature", "main"], r.feature)).toBe(true);
		expect(blocked(["gh", "pr", "merge", "7", "--squash"], r.feature)).toBe(true);
		expect(blocked(["git", "push", "origin", "main"], null)).toBe(true);
	});

	test("lets branch pushes, catching up the target, and repositories without a config through", () => {
		expect(blocked(["git", "push", "-u", "origin", "feature"], r.feature)).toBe(false);
		expect(blocked(["git", "push"], r.feature)).toBe(false);
		expect(blocked(["git", "merge", "--ff-only", "origin/main"], r.clone)).toBe(false);
		expect(blocked(["git", "merge", "--abort"], r.clone)).toBe(false);
		expect(blocked(["git", "merge", "main"], r.feature)).toBe(false);
		expect(blocked(["git", "pull"], r.clone)).toBe(false);
		expect(blocked(["git", "pull", "--ff-only", "origin", "main"], r.clone)).toBe(false);
		expect(blocked(["git", "reset", "--hard", "origin/main"], r.clone)).toBe(false);
		expect(blocked(["git", "reset", "HEAD"], r.clone)).toBe(false);
		expect(blocked(["git", "rebase", "origin/main"], r.clone)).toBe(false);
		expect(blocked(["git", "rebase", "origin/main", "main"], r.feature)).toBe(false);
		expect(blocked(["git", "rebase", "main", "feature"], r.clone)).toBe(false);
		expect(blocked(["git", "reset", "a.txt"], r.clone)).toBe(false);
		expect(blocked(["git", "reset", "--hard", "main"], r.feature)).toBe(false);
		expect(blocked(["git", "reset", "--hard", "feature"], plain.clone)).toBe(false);
		expect(blocked(["git", "push", "origin", "main"], plain.clone)).toBe(false);
		expect(blocked(["gh", "pr", "merge", "7"], plain.clone)).toBe(false);
	});
});

describe("program", () => {
	test("leaves the name alone outside Windows", () => {
		expect(program("sh", { PATH: "" }, "linux")).toBe("sh");
	});

	test.if(process.platform === "win32")("on Windows finds a program on Path even when PATH also exists, and sh beside Git's cmd folder", () => {
		const root = mkdtempSync(join(tmpdir(), "land-program-"));
		dirs.push(root);
		for (const dir of ["tools", "empty", "Git/cmd", "Git/bin"]) mkdirSync(join(root, dir), { recursive: true });
		for (const file of ["tools/tool.exe", "Git/cmd/git.exe", "Git/bin/sh.exe"]) writeFileSync(join(root, file), "");
		expect(program("tool", { Path: join(root, "tools"), PATH: join(root, "empty") }).toLowerCase()).toBe(join(root, "tools", "tool.exe").toLowerCase());
		expect(program("sh", { PATH: join(root, "Git", "cmd") })).toBe(join(root, "Git", "bin", "sh.exe"));
		expect(program("missing", { PATH: join(root, "empty") })).toBe("missing");
	});
});
