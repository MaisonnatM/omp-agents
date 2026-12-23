import { expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { TEST_LIMIT_MS } from "../src/test-limit";
import { anonymizer, SNAPSHOT_DIR, secretFindings, snapshotFindings } from "./smoke-snapshot";

// The DOM constructor type hides Bun's documented client header/protocol options.
declare const WebSocket: { new(url: string, options: Bun.WebSocketOptions): globalThis.WebSocket };

const ROOT = join(import.meta.dir, "..");

/**
 * Removes `dir`, waiting while Windows still holds files a killed server had open, which it lets go of a few seconds
 * after the exit; no event tells when, and Bun's rmSync does not retry.
 */
async function removeOnceFreed(dir: string): Promise<void> {
	for (let tries = 1; ; tries++) {
		try {
			rmSync(dir, { recursive: true, force: true });
			return;
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== "EBUSY" || tries === 50) throw err;
			await Bun.sleep(200);
		}
	}
}

test("the committed smoke snapshot holds nothing secret-like", () => {
	expect(snapshotFindings()).toEqual([]);
});

test("anonymizing hides people, keys, and home directories, the same way on every refresh", () => {
	const people = { names: ["Jane", "Doe"], logins: ["janedoe"] };
	const text = anonymizer("key", "/Users/jane/fixture", people);
	const raw = [
		"Jane Doe (@janedoe, jane.doe@corp.io) ran /Users/jane/fixture/repos/app/x.ts in /Users/jane/code,",
		`with ghp_${"a".repeat(36)} and Bearer ${"b".repeat(32)}, for Slack user U08CGNAD33R and https://linear.app/corp/issue/ENG-1.`,
	].join(" ");
	const out = text(raw);
	expect(secretFindings(raw, ["jane", "janedoe"]).length).toBeGreaterThan(0);
	expect(secretFindings(out, ["jane", "doe", "janedoe"])).toEqual([]);
	expect(out).toContain("@FIXTURE@/repos/app/x.ts");
	expect(out).toContain("/Users/me/code");
	expect(out).not.toContain("U08CGNAD33R");
	expect(out).toContain("linear.app/example/issue");
	expect(anonymizer("key", "/Users/jane/fixture", people)(raw)).toBe(out);
	expect(anonymizer("other key", "/Users/jane/fixture", people)(raw)).not.toBe(out);
});

test("a smoke server boots from the snapshot and lists its past sessions in their workspaces", async () => {
	const manifest = JSON.parse(readFileSync(join(SNAPSHOT_DIR, "manifest.json"), "utf8")) as { sessions: { id: string; workspace: string }[] };
	const port = 20_000 + Math.floor(Math.random() * 20_000);
	const reservation = Bun.listen({ hostname: "127.0.0.1", port, socket: { data() {} } });
	reservation.stop(true);
	const origin = `http://127.0.0.1:${port}`;
	const server = Bun.spawn([process.execPath, join(ROOT, "scripts", "smoke-server.ts"), "--port", String(port), "--snapshot"], {
		cwd: ROOT,
		env: { ...process.env, OMP_AGENTS_PARENT: "" },
		stdout: "pipe",
		stderr: "pipe",
	});
	const ready = Promise.withResolvers<void>();
	// One bound just inside the test's limit, so a hung server is still stopped in finally.
	const deadline = AbortSignal.timeout(TEST_LIMIT_MS * 0.9);
	deadline.onabort = () => ready.reject(new Error("The smoke server did not finish starting"));
	const stdout = (async () => {
		let output = "";
		for await (const chunk of server.stdout) {
			output += new TextDecoder().decode(chunk);
			if (output.includes("The access token is in")) ready.resolve();
		}
		return output;
	})();
	const stderr = new Response(server.stderr).text();
	let socket: WebSocket | undefined;
	try {
		await Promise.race([
			ready.promise,
			server.exited.then(async code => {
				throw new Error(`The smoke server exited (${code}): ${await stdout}\n${await stderr}`);
			}),
		]);
		deadline.onabort = null;
		const fixture = join(ROOT, "..", `oa-smoke-${port}`);
		// The fixture itself, which the server reaches through a short link on macOS and directly on Windows.
		const token = readFileSync(join(fixture, "config", "omp-agents", "token"), "utf8").trim();
		const expected = Object.fromEntries(manifest.sessions.map(session => [session.id, join(fixture, "repos", session.workspace)]));
		// The workspace each past session counts in, as the reset and the updates after it bring them: a session in a main checkout counts in its own directory.
		const listed: Record<string, string> = {};
		const placed = Promise.withResolvers<void>();
		deadline.onabort = () => placed.reject(new Error(`The past sessions never all showed in their workspaces: ${JSON.stringify(listed)}`));
		socket = new WebSocket(`ws://127.0.0.1:${port}/ws?page=${crypto.randomUUID()}`, { protocols: ["omp-agents", `bearer.${token}`], headers: { Origin: origin } });
		socket.onmessage = event => {
			const message = JSON.parse(String(event.data));
			if (message.t !== "past") return;
			for (const row of message.sessions as { sessionId: string; cwd: string; workspace: string | null }[]) listed[row.sessionId] = row.workspace ?? row.cwd;
			if (Object.entries(expected).every(([id, workspace]) => listed[id] === workspace)) placed.resolve();
		};
		await placed.promise.finally(() => {
			deadline.onabort = null;
		});
		expect(Object.keys(listed)).toEqual(expect.arrayContaining(Object.keys(expected)));
	} finally {
		deadline.onabort = null;
		socket?.close();
		// Windows passes no signal on to the server the script started, so the test ends the whole tree there.
		if (process.platform === "win32") Bun.spawnSync(["taskkill", "/T", "/F", "/PID", String(server.pid)]);
		else server.kill();
		await server.exited;
		await Promise.all([stdout, stderr]);
		await removeOnceFreed(join(ROOT, "..", `oa-smoke-${port}`));
		rmSync(`/tmp/oa-f${port}`, { force: true });
	}
});
