// Renders two sessions' prompts through every kit extension that hooks `before_agent_start`, for stable-prefix.test.ts.
// It runs in its own process: the extensions read XDG_CONFIG_HOME once, when first imported, and another test file in
// the same process may have imported them already with a different config directory.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setSystemTime } from "bun:test";
import { packageDir } from "../../src/omp/install";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "stable-prefix-")));
const config = join(scratch, "config", "omp-agents");
mkdirSync(config, { recursive: true });
writeFileSync(
	join(config, "project-list.json"),
	JSON.stringify({
		projects: [
			{ id: "p1", name: "Ship the release", goal: "", steps: [], decisions: [], log: [], sessionIds: ["alpha"], createdAt: "2026-11-20T00:00:00.000Z" },
			{ id: "p2", name: "Rotate the API key", goal: "", steps: [], decisions: [], log: [], sessionIds: ["beta"], createdAt: "2026-11-20T00:00:00.000Z" },
		],
	}),
);
// The extensions read their config directory when they load, so it is set before they are imported below.
process.env.XDG_CONFIG_HOME = join(scratch, "config");
// recheck.ts hooks a prompt only once this setting names a checkout.
process.env.OMP_RECHECK = scratch;

type Result = { systemPrompt?: string[]; message?: { content: string } } | undefined;
type Hook = (event: object, ctx: object) => Result | Promise<Result>;

const extensions = join(import.meta.dir, "agent/extensions");
// The zod omp hands extensions as `pi.zod`, so each tool's schema is built as omp builds it.
const zod: unknown = await import(createRequire(join(packageDir, "package.json")).resolve("@oh-my-pi/omptype/zod"));
const hooked = readdirSync(extensions)
	.filter(name => name.endsWith(".ts") && readFileSync(join(extensions, name), "utf8").includes('"before_agent_start"'))
	.sort();
const hooks: [string, Hook][] = [];
for (const name of hooked) {
	// Imported by path: the list is whatever extensions hook a prompt today, and a static import pulls an extension into
	// `tsc`, where its omp import does not resolve.
	const { default: extension }: { default(pi: object): void } = await import(join(extensions, name));
	const on = (event: string, handler: Hook) => event === "before_agent_start" && hooks.push([name, handler]);
	extension(new Proxy({}, { get: (_target, key) => (key === "zod" ? zod : key === "on" ? on : () => undefined) }));
}

const head = [readFileSync(join(import.meta.dir, "agent/APPEND_SYSTEM.md"), "utf8"), readFileSync(join(import.meta.dir, "agent/AGENTS.md"), "utf8")];

/** The system prompt and the messages every hook leaves for one prompt of session `sessionId` on `day`, threaded as omp threads them. */
async function render(sessionId: string, day: string, prompt: string) {
	setSystemTime(new Date(`${day}T09:00:00Z`));
	const ctx = { cwd: scratch, mode: "interactive", agent: { kind: "main", name: "main" }, sessionManager: { getSessionId: () => sessionId, getBranch: () => [] } };
	let systemPrompt = [...head];
	const messages: string[] = [];
	for (const [, hook] of hooks) {
		const result = await hook({ type: "before_agent_start", reason: "prompt", prompt, systemPrompt }, ctx);
		if (result?.systemPrompt) systemPrompt = result.systemPrompt;
		if (result?.message) messages.push(result.message.content);
	}
	return { systemPrompt: systemPrompt.join("\n"), messages: messages.join("\n") };
}

try {
	const alpha = await render("alpha", "2026-11-23", "Fix the login bug");
	const beta = await render("beta", "2026-12-01", "Write the release notes");
	const again = await render("beta", "2026-12-01", "Also the README");
	console.log(JSON.stringify({ hooked, hookNames: [...new Set(hooks.map(([name]) => name))], head: head.join("\n"), alpha, beta, again }));
} finally {
	rmSync(scratch, { recursive: true, force: true });
}
