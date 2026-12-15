/**
 * Keeps the smoke snapshot, `fixtures/smoke/`: a small anonymized copy of the smoke fixture, committed so CI and a
 * machine without the live setup can serve real-looking data. `--write` refreshes it from the live setup, `--check`
 * fails on anything secret-like in it, and `--restore` builds a fixture from it..
 */
import { createHmac, randomBytes } from "node:crypto";
import { chmodSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { type PullRequestList, parseRemote } from "../src/shared/github";
import { MEMORY_REF, memoryTip, readMemory } from "../templates/omp/agent/extensions/project-memory/memory";
import { Redactor } from "../templates/omp/agent/extensions/redact-secrets/redact";
import { type Manifest, sessionDirOf, sessionHeader } from "./smoke-fixture";

const USAGE = `Usage:
  bun scripts/smoke-snapshot.ts --write [--from <fixture dir>] [--name <word>]... [--login <github login>]...
  bun scripts/smoke-snapshot.ts --check
  bun scripts/smoke-snapshot.ts --restore --out <dir>`;

const ROOT = join(import.meta.dir, "..");
export const SNAPSHOT_DIR = join(ROOT, "fixtures", "smoke");
/** Stands for the fixture's own directory, which differs on every machine; `--restore` puts the new one back. */
const FIXTURE = "@FIXTURE@";
/** A few turns of each session: this many messages, then up to the next turn. */
const KEEP_MESSAGES = 16;
const KEEP_MEMORIES = 12;
const KEEP_PULL_REQUESTS = 5;
const MAX_STRING = 2_000;
/** A 1×1 PNG, in place of every image a session holds. */
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
/** Encrypted reasoning a model hands back, which nothing reads offline. */
const OPAQUE_KEYS: Record<string, true> = { thinkingSignature: true, textSignature: true, encrypted_content: true };
/** Its project memory writer's identity, so a restored memory reads as theirs. */
const MEMORY_IDENTITY = {
	GIT_AUTHOR_NAME: "omp project memory",
	GIT_AUTHOR_EMAIL: "project-memory@omp.invalid",
	GIT_COMMITTER_NAME: "omp project memory",
	GIT_COMMITTER_EMAIL: "project-memory@omp.invalid",
};

/** The people whose names and GitHub logins the snapshot must not hold. */
export interface People {
	names: string[];
	logins: string[];
}

interface SnapshotManifest {
	workspaces: { name: string; origin: string | null; memories: number; pullRequests: number | null; error?: string }[];
	sessions: { workspace: string; file: string; id: string; title: string | null }[];
}

const EMAIL = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const HOME_PATH = /\/(Users|home)\/(?!me(?![A-Za-z0-9._-]))[A-Za-z0-9._-]+/g;
const UUID = /(?<![0-9a-f])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f])/gi;
/** Slack's user, channel, team, bot, and file ids, such as `U08CGNAD33R`: a capital, then capitals and digits. */
const SLACK_ID = /(?<![A-Za-z0-9])([UWCDGTBF])((?=[A-Z0-9]*\d)[A-Z0-9]{8,11})(?![A-Za-z0-9])/g;
const AVATAR = /avatars\.githubusercontent\.com\/u\/\d+/g;
const LINEAR_WORKSPACE = /linear\.app\/[A-Za-z0-9_-]+/g;
const SLACK_WORKSPACE = /[A-Za-z0-9-]+\.slack\.com/g;

const alternation = (words: string[]): string | null => {
	const unique = [...new Set(words.filter(word => word.length >= 3).map(word => word.toLowerCase()))].sort((a, b) => b.length - a.length);
	return unique.length ? unique.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") : null;
};

/**
 * Anonymizes one string: the fixture's directory becomes {@link FIXTURE}, and keys, home directories, emails, logins,
 * names, avatars, UUIDs, and Slack and Linear ids become stand-ins derived from `key`, so a refresh with the same key
 * writes the same stand-in for the same value and the snapshot's diff stays small.
 */
export function anonymizer(key: string, fixtureRoot: string, people: People): (text: string) => string {
	const stand = (kind: string, value: string, length: number): string =>
		createHmac("sha256", key).update(`${kind}:${value.toLowerCase()}`).digest("hex").slice(0, length);
	const redactor = new Redactor();
	const logins = alternation(people.logins);
	const loginRe = logins ? new RegExp(`(?<![A-Za-z0-9_-])(?:${logins})(?![A-Za-z0-9_-])`, "gi") : null;
	const names = alternation(people.names);
	const nameRe = names ? new RegExp(`(?<![A-Za-z])(?:${names})(?![A-Za-z])`, "gi") : null;
	return text => {
		let out = fixtureRoot ? text.replaceAll(fixtureRoot, FIXTURE) : text;
		out = redactor.redact(out, true);
		out = out.replace(HOME_PATH, (_, root: string) => `/${root}/me`);
		out = out.replace(EMAIL, email => (email.startsWith("git@") || email.endsWith("@example.com") ? email : `person-${stand("email", email, 6)}@example.com`));
		if (loginRe) out = out.replace(loginRe, login => `user-${stand("login", login, 6)}`);
		if (nameRe) out = out.replace(nameRe, name => `${/^[A-Z]/.test(name) ? "Person" : "person"}${stand("name", name, 4)}`);
		out = out.replace(AVATAR, "avatars.githubusercontent.com/u/0");
		out = out.replace(UUID, uuid => {
			const h = stand("uuid", uuid, 32);
			return `${h.slice(0, 8)}-${h.slice(8, 12)}-${uuid[14]}${h.slice(13, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
		});
		out = out.replace(SLACK_ID, (_, kind: string, id: string) => `${kind}${stand("slack", kind + id, id.length).toUpperCase()}`);
		out = out.replace(LINEAR_WORKSPACE, "linear.app/example");
		return out.replace(SLACK_WORKSPACE, "example.slack.com");
	};
}

/** `value` with every key and string anonymized by `text`, long strings cut, images swapped for a pixel, and avatars dropped. */
function scrub(value: unknown, text: (s: string) => string): unknown {
	if (typeof value === "string") {
		const out = text(value);
		return out.length > MAX_STRING ? `${out.slice(0, MAX_STRING)} [trimmed]` : out;
	}
	if (Array.isArray(value)) return value.map(item => scrub(item, text));
	if (typeof value !== "object" || value === null) return value;
	const image = "type" in value && value.type === "image";
	return Object.fromEntries(
		Object.entries(value).map(([key, item]) => {
			if (OPAQUE_KEYS[key]) return [key, ""];
			if (key === "avatarUrl") return [key, null];
			if (image && key === "data") return [key, PIXEL];
			if (image && key === "mimeType") return [key, "image/png"];
			return [text(key), scrub(item, text)];
		}),
	);
}

/** A session's first entries: {@link KEEP_MESSAGES} messages, then the rest of that turn's tool results. */
export function trimSession(text: string): unknown[] {
	const kept: unknown[] = [];
	let messages = 0;
	for (const line of text.split("\n")) {
		if (!line) continue;
		const entry = JSON.parse(line) as { type?: string; message?: { role?: string } };
		if (entry.type === "message") {
			if (messages >= KEEP_MESSAGES && entry.message?.role !== "toolResult") break;
			messages++;
		}
		kept.push(entry);
	}
	return kept;
}

const SECRET_LIKE: [string, RegExp][] = [
	["the user's name", /maxence/i],
	["an email address", /(?<![A-Za-z0-9._%+-])(?!git@)[A-Za-z0-9._%+-]+@(?!example\.com(?![A-Za-z0-9.-]))[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/],
	["a GitHub token", /(?<![A-Za-z0-9_-])(?:gh[pousr]_[A-Za-z0-9]{8,}|github_pat_)/],
	["an API key", /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{8,}/],
	["a Slack token", /(?<![A-Za-z0-9_-])xox[abposr]-/],
	["a bearer token", /Bearer\s+(?!\[redacted)[A-Za-z0-9._~+/-]{16,}/i],
	["a home directory", /\/(?:Users|home)\/(?!me(?![A-Za-z0-9._-]))[A-Za-z0-9._-]+/],
	["a GitHub avatar", /avatars\.githubusercontent\.com\/u\/[1-9]/],
];

/** What looks secret or personal in `text`: the patterns above, the redact-secrets extension's keys, and each of `words`. */
export function secretFindings(text: string, words: string[] = []): string[] {
	const found = SECRET_LIKE.filter(([, re]) => re.test(text)).map(([label]) => label);
	if (new Redactor().redact(text, false) !== text) found.push("a key the redact-secrets extension finds");
	const listed = alternation(words);
	if (listed && new RegExp(`(?<![A-Za-z])(?:${listed})(?![A-Za-z])`, "i").test(text)) found.push("a listed name or login");
	return found;
}

/** Every string and key in `value`. */
function* strings(value: unknown): Generator<string> {
	if (typeof value === "string") yield value;
	else if (Array.isArray(value)) for (const item of value) yield* strings(item);
	else if (typeof value === "object" && value !== null) {
		for (const [key, item] of Object.entries(value)) {
			yield key;
			yield* strings(item);
		}
	}
}

/** Each snapshot file's findings, as `<file>: <what>`; empty when the snapshot is clean. */
export function snapshotFindings(dir = SNAPSHOT_DIR, words: string[] = []): string[] {
	const findings: string[] = [];
	for (const name of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
		const file = join(dir, name);
		if (!/\.jsonl?$/.test(name)) continue;
		const text = readFileSync(file, "utf8");
		const values = name.endsWith(".jsonl") ? text.split("\n").filter(Boolean).map(line => JSON.parse(line)) : [JSON.parse(text)];
		const labels = new Set<string>();
		for (const value of values) for (const string of strings(value)) for (const label of secretFindings(string, words)) labels.add(label);
		for (const label of labels) findings.push(`${name}: ${label}`);
	}
	return findings;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, "\t")}\n`;

function git(args: string[], input?: string, env?: Record<string, string>): string {
	const result = Bun.spawnSync(["git", ...args], { stdin: input === undefined ? "ignore" : Buffer.from(input), stderr: "pipe", env: { ...process.env, ...env } });
	if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString().trim()}`);
	return result.stdout.toString().trim();
}

/** The key the stand-ins derive from, kept in this repository's git directory so it never leaves this computer. */
function snapshotKey(): string {
	const file = join(resolve(ROOT, git(["-C", ROOT, "rev-parse", "--git-common-dir"])), "smoke-snapshot.key");
	if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
	return readFileSync(file, "utf8").trim();
}

/** `gh`'s output lines; throws when it fails, since a snapshot written without knowing the people would keep their names. */
async function ghLines(args: string[]): Promise<string[]> {
	const gh = Bun.spawn(["gh", ...args], { stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(gh.stdout).text(), new Response(gh.stderr).text(), gh.exited]);
	if (code !== 0) throw new Error(`gh ${args.join(" ")}: ${err.trim()}`);
	return out
		.split("\n")
		.map(line => line.trim())
		.filter(Boolean);
}

/**
 * Everyone the snapshot could name: the user, by git's `user.name`, their noreply address's login, and their account
 * name, and each author and reviewer in `list`, contributor and recent pull request author of each GitHub `origins`
 * repository, by login and by the name their GitHub profile shows.
 */
async function peopleOf(list: PullRequestList, origins: (string | null)[], extra: People): Promise<People> {
	const name = Bun.spawnSync(["git", "config", "user.name"]).stdout.toString().trim();
	const email = Bun.spawnSync(["git", "config", "user.email"]).stdout.toString().trim();
	const logins = new Set([...extra.logins, userInfo().username]);
	const noreply = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/.exec(email);
	if (noreply) logins.add(noreply[1]!);
	const visit = (value: unknown): void => {
		if (Array.isArray(value)) return value.forEach(visit);
		if (typeof value !== "object" || value === null) return;
		const isPerson = !("isBot" in value && value.isBot === true) && !("isTeam" in value && value.isTeam === true);
		if (isPerson && "login" in value && typeof value.login === "string") logins.add(value.login);
		Object.values(value).forEach(visit);
	};
	visit(list);
	for (const origin of origins) {
		const repo = origin && parseRemote(origin);
		if (!repo) continue;
		const slug = `${repo.owner}/${repo.repo}`;
		const found = await Promise.all([
			ghLines(["api", `repos/${slug}/contributors?per_page=100`, "--jq", '.[] | select(.type == "User") | .login']),
			ghLines(["pr", "list", "-R", slug, "--state", "all", "--limit", "100", "--json", "author", "--jq", ".[].author | select(.is_bot | not) | .login"]),
		]);
		for (const login of found.flat()) logins.add(login);
	}
	const names = ["maxence", ...name.split(/\s+/), ...extra.names];
	const all = [...logins];
	// A few at a time, so a hundred logins do not start a hundred `gh` processes at once; an account GitHub deleted answers
	// 404 and has no profile name left to hide.
	for (let at = 0; at < all.length; at += 8) {
		const profiles = await Promise.all(all.slice(at, at + 8).map(login => ghLines(["api", `users/${login}`, "--jq", ".name // empty"]).catch(() => [])));
		for (const profile of profiles.flat()) names.push(...profile.split(/\s+/));
	}
	return { names, logins: all };
}

/** Builds a live fixture with `scripts/smoke-fixture.ts` into `out`, or exits with its code. */
function buildLiveFixture(out: string): void {
	const built = Bun.spawnSync(["bun", join(ROOT, "scripts", "smoke-fixture.ts"), "--out", out], { stdout: "inherit", stderr: "inherit" });
	if (built.exitCode !== 0) process.exit(built.exitCode ?? 1);
}

/** Rewrites {@link SNAPSHOT_DIR} from the live fixture in `from`; returns the people it hid, for the check. */
async function writeSnapshot(from: string, extra: People): Promise<People> {
	const manifest = JSON.parse(readFileSync(join(from, "manifest.json"), "utf8")) as Manifest;
	const list = JSON.parse(readFileSync(join(from, "pull-requests.json"), "utf8")) as PullRequestList;
	const people = await peopleOf(
		list,
		manifest.workspaces.map(workspace => workspace.origin),
		extra,
	);
	const text = anonymizer(snapshotKey(), from, people);
	rmSync(SNAPSHOT_DIR, { recursive: true, force: true });
	mkdirSync(join(SNAPSHOT_DIR, "memory"), { recursive: true });
	mkdirSync(join(SNAPSHOT_DIR, "sessions"), { recursive: true });

	const trimmed: PullRequestList = {
		...list,
		repos: list.repos.map(repo => ("pullRequests" in repo ? { ...repo, pullRequests: repo.pullRequests.slice(0, KEEP_PULL_REQUESTS) } : repo)),
	};
	writeFileSync(join(SNAPSHOT_DIR, "pull-requests.json"), json(scrub(trimmed, text)));

	const snapshot: SnapshotManifest = { workspaces: [], sessions: [] };
	for (const workspace of manifest.workspaces) {
		const name = basename(workspace.fixture);
		const commonDir = join(workspace.fixture, ".git");
		const { memories } = readMemory(commonDir, memoryTip(commonDir));
		const kept = Object.fromEntries(
			Object.keys(memories)
				.sort()
				.slice(0, KEEP_MEMORIES)
				.map(slug => [slug, memories[slug as keyof typeof memories]]),
		);
		writeFileSync(join(SNAPSHOT_DIR, "memory", `${name}.json`), json(scrub({ memories: kept }, text)));
		const shown = list.repos.find(repo => repo.cwds.includes(workspace.fixture));
		snapshot.workspaces.push({
			name,
			origin: workspace.origin && text(workspace.origin),
			memories: Object.keys(kept).length,
			pullRequests: shown && "pullRequests" in shown ? Math.min(shown.pullRequests.length, KEEP_PULL_REQUESTS) : null,
			...(workspace.error ? { error: text(workspace.error) } : {}),
		});
	}
	for (const session of manifest.sessions) {
		const file = text(basename(session.fixture));
		const entries = trimSession(readFileSync(session.fixture, "utf8")).map(entry => JSON.stringify(scrub(entry, text)));
		writeFileSync(join(SNAPSHOT_DIR, "sessions", file), `${entries.join("\n")}\n`);
		snapshot.sessions.push({ workspace: basename(session.cwd), file, id: text(session.id), title: session.title && text(session.title) });
	}
	writeFileSync(join(SNAPSHOT_DIR, "manifest.json"), json(snapshot));
	return people;
}

/**
 * Builds a fixture in `out` from the snapshot, laid out as `scripts/smoke-fixture.ts` lays out a live one: a repository
 * per workspace holding its memory, the sessions moved into them, and, when `agentDir` is given, links to the rest of
 * that omp directory, so sessions the fixture's server starts keep its models and sign-ins.
 */
export function restoreSnapshot(out: string, agentDir: string | null, snapshot = SNAPSHOT_DIR): SnapshotManifest {
	// Every filled file is JSON, where a Windows path's backslashes must be escaped.
	const fill = (text: string): string => text.replaceAll(FIXTURE, JSON.stringify(out).slice(1, -1));
	const manifest = JSON.parse(fill(readFileSync(join(snapshot, "manifest.json"), "utf8"))) as SnapshotManifest;
	rmSync(out, { recursive: true, force: true });
	const sessionsOut = join(out, "agent", "sessions");
	mkdirSync(join(out, "config", "omp-agents"), { recursive: true });
	mkdirSync(join(out, "data"), { recursive: true });
	mkdirSync(sessionsOut, { recursive: true });

	const repos = manifest.workspaces.map(workspace => {
		const repo = join(out, "repos", workspace.name);
		git(["init", "-q", repo]);
		const gitDir = ["--git-dir", join(repo, ".git")];
		const blob = git([...gitDir, "hash-object", "-w", "--stdin"], readFileSync(join(snapshot, "memory", `${workspace.name}.json`), "utf8"));
		const tree = git([...gitDir, "mktree"], `100644 blob ${blob}\tmemory.json\n`);
		const commit = git([...gitDir, "commit-tree", "--no-gpg-sign", tree, "-m", "Smoke snapshot"], undefined, MEMORY_IDENTITY);
		git([...gitDir, "update-ref", MEMORY_REF, commit]);
		if (workspace.origin) git([...gitDir, "remote", "add", "origin", workspace.origin]);
		return repo;
	});
	writeFileSync(join(out, "config", "omp-agents", "workspaces.json"), json({ added: repos, hidden: [] }));
	writeFileSync(join(out, "pull-requests.json"), fill(readFileSync(join(snapshot, "pull-requests.json"), "utf8")));

	for (const session of manifest.sessions) {
		const source = join(snapshot, "sessions", session.file);
		const text = fill(readFileSync(source, "utf8"));
		const dir = sessionDirOf(sessionsOut, join(out, "repos", session.workspace));
		mkdirSync(dir, { recursive: true });
		const file = join(dir, session.file);
		writeFileSync(file, text);
		chmodSync(file, 0o444);
		if (sessionHeader(file).id !== session.id) throw new Error(`${source} names another session than its manifest's ${session.id}.`);
	}
	if (agentDir && existsSync(agentDir)) {
		for (const name of readdirSync(agentDir)) {
			if (name === "sessions") continue;
			const [target, path] = [join(agentDir, name), join(out, "agent", name)];
			// Windows makes a symlink only in Developer Mode; a junction or a hard link needs none, and removing either leaves its target.
			if (process.platform !== "win32") symlinkSync(target, path);
			else if (statSync(target).isDirectory()) symlinkSync(target, path, "junction");
			else linkSync(target, path);
		}
	}
	writeFileSync(join(out, "manifest.json"), json(manifest));
	return manifest;
}

async function main(): Promise<void> {
	const { values } = parseArgs({
		options: {
			write: { type: "boolean" },
			check: { type: "boolean" },
			restore: { type: "boolean" },
			from: { type: "string" },
			out: { type: "string" },
			name: { type: "string", multiple: true },
			login: { type: "string", multiple: true },
			help: { type: "boolean" },
		},
	});
	if (values.help || [values.write, values.check, values.restore].filter(Boolean).length !== 1 || (values.restore && !values.out)) {
		console.log(USAGE);
		process.exit(values.help ? 0 : 2);
	}
	if (values.restore) {
		const out = resolve(values.out!);
		const manifest = restoreSnapshot(out, process.env.PI_CODING_AGENT_DIR || join(homedir(), ".omp", "agent"));
		for (const s of manifest.sessions) console.log(`${s.workspace} session ${s.id}: ${s.title ?? "untitled"}`);
		console.log(`Restored the smoke snapshot into ${out}`);
		return;
	}
	let people: People = { names: values.name ?? [], logins: values.login ?? [] };
	if (values.write) {
		const from = values.from ? resolve(values.from) : join(ROOT, "tmp", "smoke-snapshot-source");
		if (!values.from) buildLiveFixture(from);
		people = await writeSnapshot(from, people);
		if (!values.from) rmSync(from, { recursive: true, force: true });
	}
	const findings = snapshotFindings(SNAPSHOT_DIR, [...people.names, ...people.logins]);
	for (const finding of findings) console.log(finding);
	if (findings.length) process.exit(1);
	console.log(`${SNAPSHOT_DIR} holds nothing secret-like.`);
}

if (import.meta.main) await main();
