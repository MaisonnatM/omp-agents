import { expect, test } from "bun:test";
import { join } from "node:path";

// The system prompt is the head of every request, cached across sessions only while its bytes stay the same.
// Each extension that hooks `before_agent_start` runs for two sessions that differ in id, date, prompt, and project;
// the system prompt they hand back must be the same bytes both times, and what differs must come as a message instead.
// The rendering runs in its own process (stable-prefix-render.ts), since the extensions fix their config directory on import.

type Rendered = { systemPrompt: string; messages: string };
const child = Bun.spawnSync([process.execPath, join(import.meta.dir, "stable-prefix-render.ts")], { stdout: "pipe", stderr: "pipe", env: { ...process.env, XDG_CONFIG_HOME: "" } });
if (child.exitCode !== 0) throw new Error(`stable-prefix-render.ts failed: ${child.stderr.toString()}`);
const { hooked, hookNames, head, alpha, beta, again }: { hooked: string[]; hookNames: string[]; head: string; alpha: Rendered; beta: Rendered; again: Rendered } = JSON.parse(child.stdout.toString());

test("every extension that hooks a prompt is rendered", () => {
	expect(hooked).toEqual(["project-memory.ts", "project.ts", "recheck.ts", "untrusted-reader.ts"]);
	expect(hookNames).toEqual(hooked);
});

test("the system prompt is byte-identical across sessions, and what differs comes as a message", () => {
	expect(alpha.systemPrompt).toBe(beta.systemPrompt);
	expect(alpha.systemPrompt).toBe(head);
	expect(alpha.messages).toContain("Ship the release");
	expect(beta.messages).toContain("Rotate the API key");
	// An unchanged note is not sent again, so each prompt appends nothing the conversation already holds.
	expect(again.messages).toBe("");
});
