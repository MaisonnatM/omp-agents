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

test("the focus file lists the session ids of the live sessions the sockets show, and closing the views removes it", () => {
	const root = mkdtempSync(join(tmpdir(), "omp-agents-heavy-focus-"));
	roots.push(root);
	const path = join(root, "heavy", "focused-4000");
	const sessionIds = new Map([
		["i1", "s1"],
		["i2", "s2"],
	]);
	const views = new Views(
		() => null,
		() => {},
		() => null,
		new HeavyFocus(path, instanceId => sessionIds.get(instanceId)),
	);
	const [one, two] = [socket(), socket()];
	const subagent: View = { kind: "live", instanceId: "i2", agentId: "x" };
	views.watch(one, [{ kind: "live", instanceId: "i1", agentId: null }, { kind: "past", sessionId: "p1" }], [], []);
	views.watch(two, [subagent, { kind: "live", instanceId: "gone", agentId: null }], [], []);
	expect(readFileSync(path, "utf8")).toBe("s1\ns2\n");

	views.watch(one, [], [], []);
	expect(readFileSync(path, "utf8")).toBe("s2\n");

	// The host switched sessions: the roster's next sync writes the new id.
	sessionIds.set("i2", "s3");
	views.sync();
	expect(readFileSync(path, "utf8")).toBe("s3\n");

	views.close();
	expect(existsSync(path)).toBe(false);
});
