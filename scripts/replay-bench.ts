/**
 * Replays a large live session through the server's transcript path and the page's store, headless, and times the
 * worktrees list. For each `--sizes` value it writes a synthetic omp session file of that many MB by repeating a
 * recorded session's entries with fresh ids and timestamps, then:
 * - load: a {@link FileTail} reads the file, its reset `items` message is serialized as the socket sends it, parsed, and
 *   applied to the page's pane store, until the store holds every item;
 * - stream: one reply of `--tokens` text tokens streams as omp's events, paced at `--token-ms`, through the server's
 *   assembler when it has one (omp's delta mode) or as whole frames (omp's full mode) otherwise, into `FileTail.live`
 *   and on to the store; then the finished message is appended to the file as omp writes it, and the run ends once the
 *   store holds the whole reply, settled.
 * The worktrees case lists `--worktrees` linked worktrees of a throwaway repository with `Worktrees.inventory`.
 * Each check fails the run unless the store holds the expected item count and reply text, and the list every worktree.
 * Usage: `bun scripts/replay-bench.ts [--sizes 61,130] [--runs 5] [--seed <omp session .jsonl>] [--tokens 2000] [--worktrees 60]`.
 */
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { ServerMsg } from "../src/shared/protocol";
import type { View } from "../src/shared/sessions";
import type { Item } from "../src/shared/transcript";
import { FileTail } from "../src/tail";
import { Transcript } from "../src/transcript";
import { Worktrees } from "../src/worktrees";
import { applyPaneMessage, type PaneMsg, paneItemsOf, retainPanes } from "../web/pane-store";

const ROOT = resolve(import.meta.dir, "..");
const { values } = parseArgs({
	options: {
		sizes: { type: "string", default: "61,130" },
		runs: { type: "string", default: "5" },
		seed: { type: "string", default: join(ROOT, "fixtures/smoke/sessions/2026-12-03T09-00-34-253Z_b1e76ded-4281-7be7-f5c2-dc2c78628619.jsonl") },
		tokens: { type: "string", default: "2000" },
		"token-ms": { type: "string", default: "1" },
		worktrees: { type: "string", default: "60" },
	},
});
const sizes = values.sizes.split(",").filter(Boolean).map(Number);
const runs = Number(values.runs);
const tokens = Number(values.tokens);
const tokenMs = Number(values["token-ms"]);
const worktreeCount = Number(values.worktrees);

/** The server's delta assembler, when this checkout has one; a checkout without it gets omp's whole frames. Dynamic since a checkout before it has no such module. */
const assembler = await import("../src/omp/stream-assembler").then(
	module => module.StreamAssembler as new () => { rebuild(event: unknown): unknown },
	() => null,
);

type Json = Record<string, unknown>;
const ID_KEYS: Record<string, true> = { id: true, parentId: true, toolCallId: true, messageId: true };

/** `value` with every id suffixed by `copy` and every timestamp moved `shift` ms later, so each copy folds into its own items. */
function rewrite(value: unknown, copy: number, shift: number, key = ""): unknown {
	if (Array.isArray(value)) return value.map(entry => rewrite(entry, copy, shift));
	if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v, copy, shift, k)]));
	if (ID_KEYS[key] && typeof value === "string") return `${value}~${copy}`;
	if (key === "timestamp" && typeof value === "number") return value + shift;
	if (key === "timestamp" && typeof value === "string" && !Number.isNaN(Date.parse(value))) return new Date(Date.parse(value) + shift).toISOString();
	return value;
}

/** The item count `lines` fold into on their own. */
function itemsOf(lines: string[]): number {
	const transcript = new Transcript();
	for (const line of lines) transcript.applyEntry(JSON.parse(line));
	return transcript.items().length;
}

const seedLines = readFileSync(values.seed, "utf8").split("\n").filter(Boolean);
const messageLines = seedLines.filter(line => (JSON.parse(line) as Json).type === "message");
const stamps = messageLines.map(line => ((JSON.parse(line) as Json).message as Json).timestamp).filter((at): at is number => typeof at === "number");
const span = Math.max(...stamps) - Math.min(...stamps) + 1000;
const headerItems = itemsOf(seedLines.filter(line => (JSON.parse(line) as Json).type !== "message"));
const perCopy = itemsOf(messageLines);
const parsedMessages = messageLines.map(line => JSON.parse(line) as unknown);

/** Writes a session of at least `mb` MB to `path`: the seed's header lines once, then its messages copied until the size; the item count it folds into. */
function writeSession(path: string, mb: number): { items: number; bytes: number; lastAt: number } {
	const target = mb * 1_000_000;
	const header = seedLines.filter(line => (JSON.parse(line) as Json).type !== "message");
	const chunks = [header.join("\n")];
	let bytes = chunks[0]!.length;
	let copies = 0;
	while (bytes < target) {
		const text = parsedMessages.map(entry => JSON.stringify(rewrite(entry, copies, copies * span))).join("\n");
		chunks.push(text);
		bytes += text.length + 1;
		copies++;
	}
	writeFileSync(path, `${chunks.join("\n")}\n`);
	return { items: headerItems + copies * perCopy, bytes, lastAt: Math.max(...stamps) + copies * span };
}

const percentile = (samples: number[], p: number): number => [...samples].sort((a, b) => a - b)[Math.min(samples.length - 1, Math.floor(samples.length * p))]!;

/** One view's server tail wired to the page's store through the socket's JSON, counting the bytes it carried. */
function wire(path: string, view: View): { tail: FileTail; sent: () => number; changed: () => Promise<void> } {
	let sent = 0;
	let wake: (() => void) | null = null;
	const changed = (): Promise<void> => {
		const { promise, resolve } = Promise.withResolvers<void>();
		wake = resolve;
		return promise;
	};
	const deliver = (msg: ServerMsg): void => {
		const text = JSON.stringify(msg);
		sent += text.length;
		applyPaneMessage(JSON.parse(text) as PaneMsg);
		wake?.();
	};
	const tail = new FileTail(
		path,
		(reset: boolean, items: Item[], removed: string[], appends?: unknown[]) => deliver({ t: "items", view, reset, items, removed, ...(appends?.length ? { appends } : {}) } as ServerMsg),
		(reset, files) => deliver({ t: "work", view, reset, files }),
	);
	return { tail, sent: () => sent, changed };
}

interface StreamRun {
	loadMs: number;
	loadBytes: number;
	streamWallMs: number;
	streamCpuMs: number;
	streamBytes: number;
	settleMs: number;
}

/** omp's events for one reply of `count` tokens, as the server reads them: delta frames for an assembler, whole frames without one. */
function* replyFrames(at: number, count: number, delta: boolean): Generator<string> {
	const messageId = "bench-reply";
	const base = { role: "assistant", content: [] as Json[], api: "anthropic-messages", provider: "anthropic", model: "bench", timestamp: at };
	yield JSON.stringify({ type: "message_start", messageId, message: base });
	let text = "";
	for (let n = 0; n < count; n++) {
		const token = `tok${n % 97} `;
		text += token;
		if (delta) {
			if (n === 0) yield JSON.stringify({ type: "message_update", messageId, message: { role: "assistant" }, assistantMessageEvent: { type: "text_start", contentIndex: 0 } });
			yield JSON.stringify({ type: "message_update", messageId, message: { role: "assistant" }, assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: token } });
		} else {
			const partial = { ...base, content: [{ type: "text", text }] };
			yield JSON.stringify({ type: "message_update", messageId, message: partial, assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: token, partial } });
		}
	}
}

/** The whole text of a reply of `count` tokens, as {@link replyFrames} streams it. */
const replyText = (count: number): string => Array.from({ length: count }, (_, n) => `tok${n % 97} `).join("");

/** Waits until `done` holds, waking on each delivery or every 5 ms; throws with `state` after `ms`, so an empty or stuck store fails the run instead of hanging it. */
async function until(done: () => boolean, changed: () => Promise<void>, state: () => string, ms = 60_000): Promise<void> {
	const deadline = performance.now() + ms;
	while (!done()) {
		if (performance.now() > deadline) throw new Error(`timed out: ${state()}`);
		await Promise.race([changed(), Bun.sleep(5)]);
	}
}

async function streamRun(dir: string, mb: number, run: number): Promise<StreamRun> {
	const path = join(dir, `bench-${mb}-${run}.jsonl`);
	const { items: expected, lastAt } = writeSession(path, mb);
	const view: View = { kind: "live", instanceId: `bench-${mb}-${run}`, agentId: null };
	retainPanes([view]);
	const { tail, sent, changed } = wire(path, view);

	const loadStart = performance.now();
	tail.poke();
	await until(() => (paneItemsOf(view)?.length ?? 0) >= expected, changed, () => `load: ${paneItemsOf(view)?.length ?? 0} of ${expected} items`);
	const loadMs = performance.now() - loadStart;
	const loadBytes = sent();
	if (paneItemsOf(view)!.length !== expected) throw new Error(`load: the store holds ${paneItemsOf(view)!.length} items, not ${expected}.`);

	const at = lastAt + 1000;
	const want = replyText(tokens);
	const stream = assembler ? new assembler() : null;
	const cpuStart = process.cpuUsage();
	const streamStart = performance.now();
	for (const line of replyFrames(at, tokens, stream !== null)) {
		const frame = JSON.parse(line) as unknown;
		const event = stream ? stream.rebuild(frame) : frame;
		if (event !== null) tail.live(t => t.applyEvent(event));
		if (tokenMs > 0) await Bun.sleep(tokenMs);
	}
	const reply = (): Item | undefined => paneItemsOf(view)?.findLast(item => item.kind === "assistant");
	const textOf = (item: Item | undefined): string => (item?.kind === "assistant" ? item.text : "");
	await until(() => textOf(reply()) === want, changed, () => `stream: the reply holds ${textOf(reply()).length} of ${want.length} characters`);
	const streamWallMs = performance.now() - streamStart;
	const cpu = process.cpuUsage(cpuStart);
	const streamCpuMs = (cpu.user + cpu.system) / 1000;
	const streamBytes = sent() - loadBytes;

	// omp writes the finished message to the file; the tail reads it and the page's live copy settles.
	const settleStart = performance.now();
	const message = { role: "assistant", content: [{ type: "text", text: want }], api: "anthropic-messages", provider: "anthropic", model: "bench", stopReason: "stop", timestamp: at };
	appendFileSync(path, `${JSON.stringify({ type: "message", id: "bench-end", parentId: null, timestamp: new Date(at).toISOString(), message })}\n`);
	tail.poke();
	const settled = (): boolean => {
		const item = reply();
		return item?.kind === "assistant" && !item.streaming && item.text === want;
	};
	await until(settled, changed, () => `settle: ${JSON.stringify(reply())?.slice(0, 200)}`);
	const settleMs = performance.now() - settleStart;
	if (paneItemsOf(view)!.length !== expected + 1) throw new Error(`stream: the store holds ${paneItemsOf(view)!.length} items, not ${expected + 1}.`);
	tail.close();
	retainPanes([]);
	rmSync(path, { force: true });
	return { loadMs, loadBytes, streamWallMs, streamCpuMs, streamBytes, settleMs };
}

const git = (cwd: string, ...args: string[]): void => {
	const result = Bun.spawnSync(["git", "-C", cwd, ...args], { stderr: "pipe" });
	if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString()}`);
};

async function worktreesRun(repo: string): Promise<number> {
	const worktrees = new Worktrees({ knownCwds: () => [repo], activity: () => [], live: () => [], serverCwd: repo, mergedPullRequests: async () => new Map() });
	const start = performance.now();
	const inventory = await worktrees.inventory(null);
	const ms = performance.now() - start;
	// Its sweep of half-done removals runs in the background; let it finish before the next run.
	await worktrees.checkout(async () => {});
	const listed = inventory.repositories[0]?.worktrees.length ?? 0;
	if (listed !== worktreeCount + 1) throw new Error(`worktrees: listed ${listed}, not ${worktreeCount + 1}. ${JSON.stringify(inventory.errors)}`);
	return ms;
}

/** `samples`' median and p90, in whole ms. */
const spread = (samples: number[]): string => `median ${percentile(samples, 0.5).toFixed(0)} ms, p90 ${percentile(samples, 0.9).toFixed(0)} ms`;
const dir = mkdtempSync(join(tmpdir(), "replay-bench-"));
try {
	console.log(`seed: ${values.seed} (${messageLines.length} messages, ${perCopy} items per copy)`);
	console.log(`streaming: ${assembler ? "omp delta frames through the assembler" : "omp whole frames"}, ${tokens} tokens every ${tokenMs} ms; runs: ${runs}; load average: ${loadavg().map(n => n.toFixed(2)).join(" ")}`);
	for (const mb of sizes) {
		const results: StreamRun[] = [];
		for (let run = 0; run < runs; run++) results.push(await streamRun(dir, mb, run));
		console.log(`${mb} MB stream:`);
		console.log(`  load to store  ${spread(results.map(r => r.loadMs))}, ${(results[0]!.loadBytes / 1e6).toFixed(1)} MB sent`);
		console.log(`  reply wall     ${spread(results.map(r => r.streamWallMs))}`);
		console.log(`  reply cpu      ${spread(results.map(r => r.streamCpuMs))}, ${(results[0]!.streamBytes / 1e6).toFixed(2)} MB sent`);
		console.log(`  settle         ${spread(results.map(r => r.settleMs))}`);
	}
	if (worktreeCount > 0) {
		const repo = join(dir, "repo");
		mkdirSync(repo);
		git(repo, "init", "-q", "-b", "main");
		git(repo, "-c", "user.email=bench@example.com", "-c", "user.name=bench", "commit", "-q", "--allow-empty", "-m", "start");
		for (let n = 0; n < worktreeCount; n++) git(repo, "worktree", "add", "-q", "-b", `bench-${n}`, join(dir, "trees", `bench-${n}`));
		const samples: number[] = [];
		for (let run = 0; run < runs; run++) samples.push(await worktreesRun(repo));
		console.log(`worktrees list (${worktreeCount}): ${spread(samples)}`);
	}
	console.log(`load average after: ${loadavg().map(n => n.toFixed(2)).join(" ")}`);
} finally {
	rmSync(dir, { recursive: true, force: true });
}
