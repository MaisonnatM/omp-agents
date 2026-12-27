/**
 * Gathers what happened in the user's repositories since the last morning brief: his own commits on each default branch,
 * the decision records and changelog lines they brought, his projects' log, and the sessions of this computer that ran
 * or still ask him something. Only the brief that is sent moves the start of the next one, so a weekend, a sleeping Mac,
 * or a refused brief loses nothing.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import { defaultBranchOf, git } from "../../src/git";
import { arrayOf, errorText, fields, isObject, isString, parseJson, str } from "../../src/json";
import { leftRequest } from "../../src/left-request";
import { endedTurn } from "../../src/live-session";
import { sessionsDir } from "../../src/omp/sessions";
import { configDir, sessionEndsFile } from "../../src/paths";
import { run, runChecked } from "../../src/proc";
import { oneLine } from "../../src/session-entries";
import { DAY_MS } from "../../src/shared/days";
import { parseProjectList, type ProjectList } from "../../src/shared/projects";
import { type EndCause, endSleeps } from "../../src/shared/sessions";
import { BRIEFS_DIR, type Facts, readJson, readState, type RepoFacts, saveState } from "./facts";

/** How long a question left in a session counts as still waiting. */
const REQUEST_DAYS = 7;
const FETCH_LIMIT_MS = 60_000;
const BODY_MAX = 700;
const REPLY_MAX = 500;

const isEnds = fields<{ ends: { sessionId: string; cause: string }[] }>({ ends: arrayOf(fields<{ sessionId: string; cause: string }>({ sessionId: isString, cause: isString })) });

/** Where the facts are read from and kept; the tests point them at a temporary directory. */
export interface Places {
	briefs: string;
	sessions: string;
	sessionEnds: string;
	projects: string;
}

export const PLACES: Places = {
	briefs: BRIEFS_DIR,
	sessions: sessionsDir,
	sessionEnds: sessionEndsFile,
	projects: join(configDir, "project-list.json"),
};

export interface GatherRequest {
	repos: readonly string[];
	/** Matches the `name <email>` of his commits; the text of anyone else's is never shown, as it is not his. */
	mine: RegExp;
	/** The names of the repositories whose changes reach their users with a version tag, such as a game's. */
	versioned?: readonly string[];
	now: number;
	/** Starts at this time instead of where the last brief stopped, which also makes it a rehearsal. */
	since?: number;
}

interface SessionRead {
	id: string;
	cwd: string;
	title: string;
	at: number;
	reply: string | null;
	request: string | null;
}

/** The main sessions of this computer with a turn ended since `from`, newest first. */
async function readSessions({ sessions, sessionEnds }: Places, from: number): Promise<SessionRead[]> {
	const ends = readJson(sessionEnds);
	const causes = new Map(isEnds(ends) ? ends.ends.map(({ sessionId, cause }) => [sessionId, cause as EndCause]) : []);
	const found: SessionRead[] = [];
	if (!existsSync(sessions)) return found;
	for await (const file of new Bun.Glob("*/*.jsonl").scan({ cwd: sessions, absolute: true })) {
		if ((await stat(file)).mtimeMs < from) continue;
		const head = (await Bun.file(file).slice(0, 16_384).text()).split("\n").map(parseJson).filter(isObject);
		const session = head.find(entry => entry.type === "session");
		const id = str(session?.id);
		const cwd = str(session?.cwd);
		const turn = endedTurn(file);
		if (id === undefined || cwd === undefined || turn === null || turn.at < from) continue;
		const cause = causes.get(id);
		// A session he or its agent ended asks nothing more, as in the Inbox.
		const request = cause === undefined || endSleeps(cause) ? leftRequest(file) : null;
		found.push({ id, cwd, title: str(head.find(entry => entry.type === "title")?.title) || str(session?.title) || "untitled", at: turn.at, reply: turn.reply, request: request?.text ?? null });
	}
	return found.sort((a, b) => b.at - a.at);
}

interface Commit {
	sha: string;
	parents: string[];
	author: string;
	at: number;
	subject: string;
	body: string;
}

async function commitsIn(path: string, ...args: string[]): Promise<Commit[]> {
	const text = await git(path, "log", "--format=%H%x1f%P%x1f%an <%ae>%x1f%ct%x1f%s%x1f%b%x1e", ...args);
	return text.split("\x1e").flatMap(record => {
		const [sha, parents, author, at, subject, body] = record.trim().split("\x1f");
		return sha && parents !== undefined && author !== undefined && subject !== undefined ? [{ sha, parents: parents.split(" ").filter(Boolean), author, at: Number(at) * 1000, subject, body: body ?? "" }] : [];
	});
}

const stamp = (at: number): string => new Date(at).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });
const list = (title: string, lines: readonly string[]): string[] => (lines.length === 0 ? [] : [`\n### ${title}`, ...lines]);

/** His projects' log lines about the repository at `path` since `from`, each with the session that wrote it. */
function projectLines(projects: ProjectList["projects"], path: string, from: number): { line: string; sessionId: string | undefined }[] {
	return projects.filter(({ workspace }) => workspace === path).flatMap(({ name, log }) =>
		log.flatMap(({ at, sessionId, text }) => {
			const time = new Date(at).getTime();
			return time >= from ? [{ line: `- ${stamp(time)} ${name}: ${oneLine(text, REPLY_MAX)}${sessionId ? ` (session:${sessionId})` : ""}`, sessionId: sessionId ?? undefined }] : [];
		}),
	);
}

/** One repository's facts and how the writer reads them; `facts` is `null` when he landed nothing there. */
async function readRepo(path: string, start: { from: number; sha: string | undefined }, { mine, versioned }: GatherRequest, sessions: readonly SessionRead[], projects: ProjectList["projects"]): Promise<{ head: string; facts: RepoFacts | null; text: string }> {
	const fetched = await runChecked(["git", "-C", path, "fetch", "--quiet", "origin"], { timeoutMs: FETCH_LIMIT_MS }).then(() => null, errorText);
	const branch = (await defaultBranchOf(path)) ?? "main";
	const head = (await git(path, "rev-parse", `origin/${branch}`)).trim();
	const kept = start.sha !== undefined && (await run(["git", "-C", path, "merge-base", "--is-ancestor", start.sha, head])).code === 0;
	const base = kept ? start.sha! : (await git(path, "rev-list", "-1", "--first-parent", `--before=${new Date(start.from).toISOString()}`, head)).trim();
	const range = base === "" ? head : `${base}..${head}`;

	const all = await commitsIn(path, range);
	const byHim = new Map(all.filter(({ author }) => mine.test(author)).map(commit => [commit.sha, commit]));
	const repo = basename(path);
	if (byHim.size === 0) return { head, facts: null, text: "" };

	const version = versioned?.includes(repo) ? (await git(path, "describe", "--tags", "--abbrev=0", head)).trim() : null;
	const unreleased = version === null ? [] : (await git(path, "rev-list", `${version}..${head}`)).split("\n").filter(sha => byHim.has(sha));
	const landed = (await commitsIn(path, "--first-parent", range)).filter(({ sha }) => byHim.has(sha));
	const landings: string[] = [];
	for (const { sha, parents, at, subject, body } of landed) {
		landings.push(`- ${sha.slice(0, 10)} ${stamp(at)} ${subject}${unreleased.includes(sha) ? ` (not in ${version} yet)` : ""}`);
		const said = oneLine(body.replace(/^(?:Divergence: None|Omp-Session: .*|Co-authored-by: .*)$/gim, ""), BODY_MAX);
		if (said) landings.push(`  ${said}`);
		if (parents.length < 2) continue;
		for (const inner of await commitsIn(path, "--no-merges", `${parents[0]}..${parents[1]}`)) if (byHim.has(inner.sha)) landings.push(`  - ${inner.sha.slice(0, 10)} ${inner.subject}`);
	}

	const touched = await git(path, "log", "--no-merges", "--format=%x1e%H", "--name-only", range, "--", "docs/decisions", "decisions");
	const decisions = [...new Set(touched.split("\x1e").flatMap(record => {
		const [sha, ...files] = record.trim().split("\n");
		return sha !== undefined && byHim.has(sha) ? files.filter(file => file.endsWith(".md")) : [];
	}))].sort();
	const changelog = base === "" ? [] : (await git(path, "diff", "--unified=0", base, head, "--", "CHANGELOG.md")).split("\n").filter(line => /^\+(?!\+\+)./.test(line)).map(line => line.slice(1));

	const here = sessions.filter(({ cwd }) => cwd === path || cwd.startsWith(path + sep) || cwd.startsWith(`${path}-`));
	const waiting = here.filter(({ request }) => request !== null);
	const ran = here.filter(({ request, at }) => request === null && at >= start.from);
	const log = projectLines(projects, path, start.from);
	const shown = ({ id, title, at }: SessionRead): string => `- session:${id} ${stamp(at)} « ${title} »`;
	const others = all.length - byHim.size;

	const text = [
		`## ${repo}`,
		`Checkout: ${path}. Read a commit with \`git -C ${path} show <sha>\`, a record with \`git -C ${path} show ${head.slice(0, 10)}:<path>\`.`,
		...(fetched === null ? [] : [`git fetch failed (${fetched}), so newer commits may be missing: say so in the day's risk.`]),
		...(others > 0 ? [`${others} commits by other people are left out.`] : []),
		...(here.length === 0 ? ["No session of this repository ran on this computer, so its questions are unknown here."] : []),
		...list(`Merged into ${branch}, which does not mean online`, landings),
		...list("New changelog lines", changelog),
		...list("Decision records added or changed", decisions.map(file => `- decision:${file}`)),
		...list("Sessions that ended on a request to him", waiting.map(session => `${shown(session)}\n  Asks: ${oneLine(session.request!, REPLY_MAX)}`)),
		...list("His projects' log", log.map(({ line }) => line)),
		...list("Other sessions since the last brief", ran.map(session => `${shown(session)}${session.reply ? `\n  ${oneLine(session.reply, REPLY_MAX)}` : ""}`)),
	].join("\n");
	const ids = [...waiting, ...ran].map(({ id }) => id).concat(log.flatMap(({ sessionId }) => sessionId ?? []));
	return { head, facts: { repo, path, commits: [...byHim.keys()], unreleased, decisions, sessions: [...new Set(ids)] }, text };
}

/** Gathers the facts into a new folder, whose path it answers, or `null` when he changed no repository since the last brief. */
export async function gather(request: GatherRequest, places: Places = PLACES): Promise<{ dir: string; facts: Facts } | null> {
	const { now, since } = request;
	const state = since === undefined ? readState(places.briefs) : null;
	const from = since ?? state?.until ?? now - DAY_MS;
	// The first brief starts here for good, so one that is not sent is told again the next day.
	if (since === undefined && state === null) saveState({ to: from, heads: {} }, places.briefs);
	const sessions = await readSessions(places, Math.min(from, now - REQUEST_DAYS * DAY_MS));
	const projects = parseProjectList(readJson(places.projects))?.projects ?? [];
	const paths = request.repos.map(path => resolve(path));
	const reads = await Promise.all(paths.map(path => readRepo(path, { from, sha: state?.heads[path] }, request, sessions, projects)));
	const repos = reads.flatMap(({ facts }) => facts ?? []);
	if (repos.length === 0) return null;

	const facts: Facts = { from, to: now, rehearsal: since !== undefined, repos, heads: Object.fromEntries(paths.map((path, index) => [path, reads[index]!.head])) };
	const dir = join(places.briefs, `${new Date(now).toLocaleString("sv-SE").replace(" ", "-").replaceAll(":", "")}${facts.rehearsal ? "-rehearsal" : ""}`);
	mkdirSync(places.briefs, { recursive: true, mode: 0o700 });
	// Fails when the folder exists, since a brief already settled there would let this one through unchecked.
	mkdirSync(dir, { mode: 0o700 });
	writeFileSync(join(dir, "facts.json"), `${JSON.stringify(facts, null, "\t")}\n`);
	writeFileSync(join(dir, "facts.md"), `# From ${stamp(from)} to ${stamp(now)}\n\n${reads.flatMap(({ text }) => text || []).join("\n\n")}\n`);
	return { dir, facts };
}
