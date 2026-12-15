import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { View } from "../shared/sessions";
import { HeavyFocus } from "./heavy-focus";
import { type Socket, type SocketData, Views } from "./views";

const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const socket = (): Socket =>
	({ data: { views: new Map(), media: new Map(), trajectories: new Map() } as SocketData, send() {}, subscribe() {}, unsubscribe() {} }) as unknown as Socket;

test("the focus file lists the running conversations the sockets show, and closing the views removes it", () => {
	const root = mkdtempSync(join(tmpdir(), "omp-agents-heavy-focus-"));
	roots.push(root);
	const path = join(root, "heavy", "focused-4000");
	const running = new Set(["s1", "s2"]);
	const views = new Views(
		() => null,
		() => {},
		() => null,
		new HeavyFocus(path, sessionId => running.has(sessionId)),
	);
	const [one, two] = [socket(), socket()];
	const subagent: View = { sessionId: "s2", agentId: "x" };
	views.watch(one, [{ sessionId: "s1", agentId: null }, { sessionId: "asleep", agentId: null }], [], []);
	views.watch(two, [subagent], [], []);
	expect(readFileSync(path, "utf8")).toBe("s1\ns2\n");

	views.watch(one, [], [], []);
	expect(readFileSync(path, "utf8")).toBe("s2\n");

	// The conversation went to sleep: the roster's next sync drops it.
	running.delete("s2");
	views.sync();
	expect(readFileSync(path, "utf8")).toBe("");

	views.close();
	expect(existsSync(path)).toBe(false);
});
