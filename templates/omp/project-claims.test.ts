import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageDir } from "../../src/omp/install";

// Loads one extension in its own process, whose config directory is the test's, and runs its tools in order as one session does.
const loader = `
import { createRequire } from "node:module";
import { join } from "node:path";
const z = await import(createRequire(join(process.argv[2], "package.json")).resolve("@oh-my-pi/omptype/zod"));
const input = JSON.parse(process.argv[4]);
const tools = {};
(await import(process.argv[3])).default({ zod: z, on() {}, registerTool(tool) { tools[tool.name] = tool; }, getActiveTools: () => [], async setActiveTools() {} });
const ctx = { cwd: process.cwd(), hasUI: false, sessionManager: { getSessionId: () => "me" }, agent: { kind: "main" } };
const runs = [];
for (const { $tool, ...params } of input) {
	const result = await tools[$tool].execute("call", params, undefined, undefined, ctx);
	runs.push({ isError: result.isError ?? false, text: result.content[0].text });
}
console.log(JSON.stringify(runs));
`;

const roots: string[] = [];
afterAll(() => { for (const dir of roots) rmSync(dir, { recursive: true, force: true }); });

/** A config directory whose project Migration has step 1 claimed by another session and step 2 by session `me`, neither ticked. */
function projectConfig() {
	const root = mkdtempSync(join(tmpdir(), "project-claims-"));
	roots.push(root);
	const config = join(root, "omp-agents");
	mkdirSync(config);
	const steps = [{ id: "s1", text: "Schema", done: false, sessionId: "other" }, { id: "s2", text: "Backfill", done: false, sessionId: "me" }];
	writeFileSync(join(config, "project-list.json"), JSON.stringify({ projects: [{ id: "p1", name: "Migration", goal: "", steps, decisions: [], log: [], sessionIds: ["me", "other"] }] }));
	const inbox = join(config, "project-inbox");
	const run = (extension: "end-session" | "project", calls: object[]): { isError: boolean; text: string }[] => {
		const child = Bun.spawnSync([process.execPath, "run", "-", packageDir, join(import.meta.dir, `agent/extensions/${extension}.ts`), JSON.stringify(calls)], {
			stdin: Buffer.from(loader), stdout: "pipe", stderr: "pipe", env: { ...Bun.env, XDG_CONFIG_HOME: root },
		});
		if (child.exitCode !== 0) throw new Error(child.stderr.toString());
		return JSON.parse(child.stdout.toString());
	};
	const changes = () => (existsSync(inbox) ? readdirSync(inbox).filter(name => name.endsWith(".json")).sort().map(name => JSON.parse(readFileSync(join(inbox, name), "utf8"))) : []);
	return { inbox, run, changes };
}

test("end_session refuses while this session holds a claimed step it has not ticked, and ends once the step is ticked, counting a tick the dashboard has not applied yet", () => {
	const { inbox, run } = projectConfig();
	expect(run("end-session", [{ $tool: "end_session" }])).toEqual([{
		isError: true,
		text: 'This session still holds step 2 "Backfill" of Migration, not ticked, so it does not end. Once the work has landed, tick each with project_update and log one line on what you did; if the work is abandoned, release it with project_update\'s release and log why. Then call end_session again.',
	}]);
	mkdirSync(inbox);
	writeFileSync(join(inbox, "1-tick.json"), JSON.stringify({ op: "set-step", projectId: "p1", stepId: "s2", done: true }));
	expect(run("end-session", [{ $tool: "end_session" }])[0]!.isError).toBe(false);
});

test("project_update ticks a step this session holds, and refuses one another session holds, leaving no change", () => {
	const { run, changes } = projectConfig();
	const [refused, ticked] = run("project", [{ $tool: "project_update", action: "tick", step: "1" }, { $tool: "project_update", action: "tick", step: "2" }]);
	expect(refused!.isError).toBe(true);
	expect(refused!.text).toContain('"Schema" is not ticked: session other holds it');
	expect(ticked).toEqual({ isError: false, text: 'Ticked "Backfill".' });
	expect(changes()).toEqual([{ op: "set-step", projectId: "p1", stepId: "s2", done: true }]);
});

test("project_update's release frees every step this session claimed and has not ticked, after which end_session ends it, and refuses when it holds none", () => {
	const { run, changes } = projectConfig();
	expect(run("project", [{ $tool: "project_update", action: "release" }, { $tool: "project_update", action: "release" }])).toEqual([
		{ isError: false, text: 'Released step 2 "Backfill" of Migration; other sessions may take it now.' },
		{ isError: true, text: "This session holds no step it has not ticked." },
	]);
	expect(changes()).toEqual([{ op: "release-steps", sessionId: "me" }]);
	expect(run("end-session", [{ $tool: "end_session" }])[0]!.isError).toBe(false);
});
