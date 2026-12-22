/**
 * The images a transcript's tools returned, such as browser screenshots and `read`s of image files, and the image files
 * the session wrote that a tool call or its result named, such as a script's `page.png`, with those of its subagents at
 * any depth. Half the screenshots in a session sit in its subagents' files, so a view collects them all.
 * A named file counts as written when its modification time is at or after the start of the tree's own session, which
 * leaves out the paths that source code and old files mention; each path shows once across the tree, its oldest entry.
 * The same read collects the tree's sources: the web pages and remote items its tools opened, each URL once, its oldest entry,
 * with GitHub items a call named only by number placed in the repository `origin` names in the call's directory.
 */
import { isInside } from "./shared/any-path";
import { stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { repoOf as githubRepoOf } from "./github";
import { isObject, str } from "./json";
import { FoldedFile, ReadQueue, withoutBulkyDetails } from "./line-reader";
import { expandHome } from "./paths";
import { entryTime, imagesOf, textOf, toolCallsOf, toolResultOf, toolSummary } from "./session-entries";
import type { Repo } from "./shared/github";
import { type AgentMedia, type AgentSource, isVideoExtension, MEDIA_FILE_EXTENSIONS, mediaUrl, newestMediaFirst } from "./shared/transcript";
import { artifactsDir, subagentFiles } from "./subagents";

const IMAGE_EXTENSIONS = MEDIA_FILE_EXTENSIONS.filter(extension => !isVideoExtension(extension)).join("|");
/** Only a line holding a tool call, an image, a path to an image file, or the session header can add media; skipping the rest before `JSON.parse` keeps a session with many subagents cheap. */
const MARKERS = ['"type":"toolCall"', '"type":"image"', '"type":"session"'];
const IMAGE_NAME = new RegExp(String.raw`\.(?:${IMAGE_EXTENSIONS})\b`, "i");
/** An absolute, `~/`, or relative path to an image file in text, not part of a web address or of a longer name such as `shot.png.bak`. */
const IMAGE_PATH = new RegExp(String.raw`(?<![\w~./:-])(?:[a-z]:[\\/][\w.@+~-]+(?:[\\/][\w.@+~-]+)*|(?:~\/|\.{0,2}\/)?[\w.@+~-]+(?:\/[\w.@+~-]+)*)\.(?:${IMAGE_EXTENSIONS})(?!\.?[\w/])`, "gi");
const IMAGE_FILE = new RegExp(String.raw`\.(?:${IMAGE_EXTENSIONS})$`, "i");
/** A tool result's call id, read without parsing the result, which can be large; omp writes `role` then `toolCallId` first. */
const RESULT_CALL_ID = /"role":"toolResult","toolCallId":"([^"\\]+)"/;
/** A host that serves only this computer, such as a dev server, whose pages are no source. */
const LOOPBACK = /^(?:localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1?\])$/;
/** A GitHub pull request or issue omp's `read` opens: `pr://owner/repo/N` or `issue://owner/repo/N`, with any subpath. */
const GITHUB_ITEM = /^(pr|issue):\/\/([\w.-]+)\/([\w.-]+)\/(\d+)(?:[/?#]|$)/;
/** A URL a browser `open`, `goto`, or `navigate` call in `eval` code takes, as a string or an object's `url`. */
const BROWSER_URL = /\b(?:open|goto|navigate)\(\s*(?:\{[^}]*?\burl\s*:\s*)?["'`](https?:\/\/[^"'`\s]+)["'`]/g;
const ANY_URL = /https?:\/\/[^\s"'`<>()[\]]+/g;
/** An item in the call's own repository: `pr://N`, `issue://N`, or `git://commit/<sha>`, with any subpath. */
const LOCAL_ITEM = /^(?:(pr|issue):\/\/(\d+)|git:\/\/commit\/([\da-f]{7,40}))(?:[/?#]|$)/i;
/** A `gh pr` or `gh issue` call that shows one item, with its arguments up to the end of that shell command. */
const GH_VIEW = /\bgh\s+(pr|issue)\s+(?:view|diff|checks)\b([^|;&\n]*)/g;
/** A `gh api` read of one pull request, issue, or commit. */
const GH_API = /\bgh\s+api\s+["']?\/?repos\/([\w.-]+)\/([\w.-]+)\/(pulls|issues|commits)\/(\w+)/g;
/** An MCP tool run as a shell command, as omp runs them: `mcp-linear retrieveentities`, or `mcp__linear_get_issue` in older sessions, with its arguments up to the end of that command. */
const MCP_COMMAND = /(?:^|[;&|(]\s*)mcp(?:__([a-z\d]+)_|-([a-z\d]+)\s+)([a-z\d_]+)([^|;&\n]*)/gm;
/** An MCP tool that reads, by the verb after its server's name, as `mcp__sentry_get_sentry_resource` or `mcp__slack_read_thread`. */
const MCP_READ = /mcp__[a-z\d]+_(?:(?:get|read|fetch|find|analyze)_|retrieveentities\b)/;
/** An MCP tool that lists or searches items, as `mcp__sentry_search_issues` or Linear's `mcp__linear_listissues`. */
const MCP_LIST = /^mcp__[a-z\d]+_(?:(?:list|search)_|listissues$|searchentities$)/;
/** The host of each MCP server whose items have web pages, by server name. */
const MCP_HOSTS: Record<string, string> = { linear: "linear.app", sentry: "sentry.io", slack: "slack.com" };
/** A page `web_search` cites: `[1] Title`, then its address on the next line. */
const CITED_URL = /^\[\d+\][^\n]*\n\s+(https?:\/\/\S+)/gm;

/** An image file a tool call or its result named, which the tree lists once it knows the session wrote it. */
type NamedFile = Omit<AgentMedia, "src" | "path"> & { path: string };

/** A GitHub page by its path, as `pull/42`, in the repository `origin` names in `cwd`, for a call that named no repository. */
interface RepoPage {
	cwd: string;
	path: string;
}
/** A source's address, or its GitHub page until the tree knows the repository. */
type Target = string | RepoPage;
type FoldSource = Omit<AgentSource, "url"> & { target: Target };

/** What a call opens: the targets its arguments name, and how to read the ones only its result names. */
interface CallSources {
	targets: Target[];
	/** The addresses a result names that the call opened, for a call whose arguments hold only an ID or a query. */
	fromResult: ((text: string) => string[]) | null;
}
const NO_SOURCES: CallSources = { targets: [], fromResult: null };

/** What a tool call told, by call id, until its result arrives. */
interface CallFacts {
	summary: string;
	/** The directory its relative paths resolve against: its own `cwd` argument, else the session's. */
	base: string | null;
	/** The image file a `read` opened; `null` for any other call. */
	read: string | null;
	/** The image files its arguments name; none for a `read`, whose image the result returns. */
	named: string[];
	/** The web addresses it opens, which count once it succeeds. */
	sources: Target[];
	fromResult: CallSources["fromResult"];
}

/** `raw` as an `http:` or `https:` address off this computer, as the URL parser writes it; `null` for any other. */
function webUrl(raw: string): string | null {
	const url = URL.parse(raw.replace(/[.,;:!?]+$/, ""));
	return url && (url.protocol === "http:" || url.protocol === "https:") && !LOOPBACK.test(url.hostname) ? url.href : null;
}

function urlsIn(texts: string[], pattern: RegExp, group = 0): string[] {
	return texts.flatMap(text => [...text.matchAll(pattern)].flatMap(match => webUrl(match[group]!) ?? []));
}

/**
 * The addresses tool call `name` opens with `args`: a `read` of a URL or a GitHub item, a fetch, a browser page, the pages
 * a web search cites, a `gh` or MCP command in a shell call, or the item an MCP read or the items an MCP list names.
 */
function sourcesOf(name: string, args: Record<string, unknown>, base: string | null): CallSources {
	if (name === "read") {
		if (typeof args.path !== "string") return NO_SOURCES;
		const item = GITHUB_ITEM.exec(args.path);
		if (item) return { targets: [`https://github.com/${item[2]}/${item[3]}/${item[1] === "pr" ? "pull" : "issues"}/${item[4]}`], fromResult: null };
		const local = LOCAL_ITEM.exec(args.path);
		if (local) return base === null ? NO_SOURCES : { targets: [{ cwd: base, path: local[3] ? `commit/${local[3]}` : `${local[1] === "pr" ? "pull" : "issues"}/${local[2]}` }], fromResult: null };
		const url = webUrl(args.path);
		return { targets: url ? [url] : [], fromResult: null };
	}
	if (name === "web_fetch" || name === "fetch" || name === "browser") return { targets: typeof args.url === "string" ? urlsIn([args.url], ANY_URL) : [], fromResult: null };
	if (name === "eval") return { targets: typeof args.code === "string" ? urlsIn([args.code], BROWSER_URL, 1) : [], fromResult: null };
	if (name === "web_search") return { targets: [], fromResult: text => urlsIn([text], CITED_URL, 1) };
	if (name === "bash") return typeof args.command === "string" ? commandSources(args.command, base) : NO_SOURCES;
	if (name.startsWith("mcp__")) return mcpSources(name, stringsOf(args));
	if (name === "write" && typeof args.path === "string" && MCP_READ.test(args.path)) return { targets: urlsIn(stringsOf(args.content), ANY_URL), fromResult: null };
	return NO_SOURCES;
}

/** The `gh` reads and MCP commands in shell `command`, run in `base`. */
function commandSources(command: string, base: string | null): CallSources {
	const targets: Target[] = [];
	const readers: ((text: string) => string[])[] = [];
	for (const [, kind, rest] of command.matchAll(GH_VIEW)) {
		const target = ghTarget(kind!, rest!, base);
		if (target) targets.push(target);
	}
	for (const [, owner, repo, kind, id] of command.matchAll(GH_API)) targets.push(`https://github.com/${owner}/${repo}/${kind === "pulls" ? "pull" : kind === "commits" ? "commit" : "issues"}/${id}`);
	for (const [, server, shellServer, tool, rest] of command.matchAll(MCP_COMMAND)) {
		const sources = mcpSources(`mcp__${server ?? shellServer}_${tool}`, [rest!]);
		targets.push(...sources.targets);
		if (sources.fromResult) readers.push(sources.fromResult);
	}
	return { targets, fromResult: readers.length === 0 ? null : text => readers.flatMap(read => read(text)) };
}

/** The item a `gh pr|issue view|diff|checks` call with arguments `rest` shows: by URL, by number in its `-R`/`--repo` repository, else in `base`'s. */
function ghTarget(kind: string, rest: string, base: string | null): Target | null {
	const tokens = rest.trim().split(/\s+/).map(token => token.replace(/^["']|["']$/g, ""));
	let repo = "";
	let target = "";
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i]!;
		if (token === "-R" || token === "--repo") repo = tokens[++i] ?? "";
		else if (token.startsWith("--repo=")) repo = token.slice("--repo=".length);
		else if (target === "" && !token.startsWith("-")) target = token;
	}
	const url = webUrl(target);
	if (url) return new URL(url).hostname === "github.com" ? url : null;
	const number = /^#?(\d+)$/.exec(target)?.[1];
	if (!number) return null;
	const path = `${kind === "pr" ? "pull" : "issues"}/${number}`;
	const owner = /^([\w.-]+)\/([\w.-]+)$/.exec(repo);
	if (owner) return `https://github.com/${owner[1]}/${owner[2]}/${path}`;
	return base === null ? null : { cwd: base, path };
}

/**
 * What MCP tool `name` opens with argument `texts`: a read opens the URLs it names, else the item its result names; a
 * list or search opens every item its result names. Items count only on the server's own web host, so a call that writes opens nothing.
 */
function mcpSources(name: string, texts: string[]): CallSources {
	const host = MCP_HOSTS[/^mcp__([a-z\d]+)_/.exec(name)?.[1] ?? ""];
	if (MCP_LIST.test(name)) return { targets: [], fromResult: host ? text => urlsIn([text], ANY_URL).filter(url => isOn(url, host)) : null };
	if (!MCP_READ.test(name)) return NO_SOURCES;
	const named = urlsIn(texts, ANY_URL);
	if (named.length > 0 || !host) return { targets: named, fromResult: null };
	return { targets: [], fromResult: text => ownUrl(text, host) ?? urlsIn([text], ANY_URL).filter(url => isOn(url, host)).slice(0, 1) };
}

function isOn(url: string, host: string): boolean {
	const { hostname } = new URL(url);
	return hostname === host || hostname.endsWith(`.${host}`);
}

/** The `url` field of a JSON object result, as Linear's reads answer, when it is on `host`; the first address in the text can be a link in the item's description. */
function ownUrl(text: string, host: string): string[] | null {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	const url = isObject(value) && typeof value.url === "string" ? webUrl(value.url) : null;
	return url && isOn(url, host) ? [url] : null;
}

/** `path` absolute: as it is when absolute or `~/`, else against `base`; `null` for a relative path without one. */
function absolutePath(path: string, base: string | null): string | null {
	const expanded = expandHome(path);
	if (isAbsolute(expanded)) return resolve(expanded);
	return base === null ? null : resolve(base, expanded);
}

function imagePaths(text: string, base: string | null): string[] {
	return [...text.matchAll(IMAGE_PATH)].flatMap(([found]) => absolutePath(found, base) ?? []);
}

/** Every string in `value`, at any depth. */
function stringsOf(value: unknown): string[] {
	if (typeof value === "string") return [value];
	if (Array.isArray(value)) return value.flatMap(stringsOf);
	return isObject(value) ? Object.values(value).flatMap(stringsOf) : [];
}

/** One transcript's images and named image files, each oldest first. */
class MediaFold {
	readonly #agentId: string | null;
	readonly #calls = new Map<string, CallFacts>();
	/** The session's directory, from its header. */
	#cwd: string | null = null;
	/** When the session started, from its header, in ms since the epoch. */
	start: number | null = null;
	readonly media: AgentMedia[] = [];
	readonly named: NamedFile[] = [];
	readonly sources: FoldSource[] = [];

	constructor(agentId: string | null) {
		this.#agentId = agentId;
	}

	applyLine(line: string): void {
		if (!MARKERS.some(marker => line.includes(marker)) && !IMAGE_NAME.test(line)) {
			const callId = RESULT_CALL_ID.exec(line)?.[1];
			// A result naming nothing still lists the files its call named, and the sources its call opened.
			const pending = callId === undefined ? undefined : this.#calls.get(callId);
			if (!pending?.named.length && !pending?.sources.length && !pending?.fromResult) {
				if (callId) this.#calls.delete(callId);
				return;
			}
		}
		let entry: unknown;
		try {
			entry = JSON.parse(withoutBulkyDetails(line));
		} catch {
			return;
		}
		if (!isObject(entry)) return;
		if (entry.type === "session") {
			this.start = entryTime(entry);
			const cwd = str(entry.cwd);
			this.#cwd = cwd && isAbsolute(cwd) ? cwd : null;
			return;
		}
		if (entry.type !== "message" || !isObject(entry.message)) return;
		for (const call of toolCallsOf(entry.message)) this.#calls.set(call.id, this.#factsOf(call.name, call.args, call.intent));
		const result = toolResultOf(entry.message);
		if (!result) return;
		const call = result.callId === undefined ? undefined : this.#calls.get(result.callId);
		if (result.callId) this.#calls.delete(result.callId);
		const summary = call?.summary ?? "";
		const at = entryTime(entry) ?? (typeof entry.message.timestamp === "number" ? entry.message.timestamp : 0);
		const facts = { agentId: this.#agentId, tool: result.toolName, summary, at };
		for (const src of imagesOf(result.content).images ?? []) this.media.push({ src, path: call?.read ?? null, ...facts });
		const named = new Set([...(call?.named ?? []), ...imagePaths(textOf(result.content), call?.base ?? this.#cwd)]);
		for (const path of named) this.named.push({ path, ...facts });
		if (!result.isError && call) {
			const targets = call.fromResult ? [...call.sources, ...call.fromResult(textOf(result.content))] : call.sources;
			for (const target of new Set(targets)) this.sources.push({ target, ...facts });
		}
	}

	#factsOf(name: string, args: Record<string, unknown>, intent: string | undefined): CallFacts {
		const base = typeof args.cwd === "string" ? absolutePath(args.cwd, this.#cwd) : this.#cwd;
		const summary = toolSummary(args, intent);
		const { targets: sources, fromResult } = sourcesOf(name, args, base);
		if (name !== "read") return { summary, base, read: null, named: stringsOf(args).flatMap(text => imagePaths(text, base)), sources, fromResult };
		const path = typeof args.path === "string" && IMAGE_FILE.test(args.path) ? absolutePath(args.path, base) : null;
		return { summary, base, read: path, named: [], sources, fromResult };
	}
}

/** Lists `a` and `b`, each ordered by {@link newestMediaFirst}, as one ordered list; an item equal to one of `a` follows it, as in a stable sort of `[...a, ...b]`. */
function merge(a: AgentMedia[], b: AgentMedia[]): AgentMedia[] {
	const merged: AgentMedia[] = [];
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) merged.push(newestMediaFirst(b[j]!, a[i]!) < 0 ? b[j++]! : a[i++]!);
	while (i < a.length) merged.push(a[i++]!);
	while (j < b.length) merged.push(b[j++]!);
	return merged;
}

/** The images and sources of transcript `path` and of every subagent transcript in its artifacts directory. */
export class MediaTree {
	readonly path: string;
	/** omp's lock sidecar beside the file, the only change a burst of appends can surface as on macOS. */
	readonly #lock: string;
	readonly #dir: string;
	readonly #own: FoldedFile<MediaFold>;
	/** Subagent transcripts by path, at any depth. */
	readonly #subagents = new Map<string, FoldedFile<MediaFold>>();
	readonly #emit: (reset: boolean, media: AgentMedia[], sources: AgentSource[]) => void;
	readonly #reads = new ReadQueue(() => this.#read());
	#media: AgentMedia[] = [];
	/** The paths of the files {@link #media} lists, each once. */
	readonly #paths = new Set<string>();
	/** Oldest first, each URL once. */
	#sources: AgentSource[] = [];
	/** The URLs {@link #sources} lists. */
	readonly #urls = new Set<string>();
	/**
	 * Whether the session wrote each named file, by path, and when that was checked: a mention no newer than the check
	 * takes its verdict, and a later one checks again, since the session may have written the file since.
	 */
	readonly #checks = new Map<string, { at: number; written: Promise<boolean> }>();
	#loaded = false;
	#closed = false;
	/** Whether a change under the artifacts directory came since the last read, so the next one lists and reads the subagent files too; the first read does. */
	#subagentsChanged = true;
	readonly #repoOf: (cwd: string) => Promise<Repo | null>;

	/**
	 * `agentId` names the agent of `path` itself; `emit` gets the whole lists once the first read finishes, then the images
	 * and sources each later read added, or the whole lists again after a file was rewritten. `repoOf` names the GitHub
	 * repository of a directory, for the items a call named only by number.
	 */
	constructor(
		path: string,
		agentId: string | null,
		emit: (reset: boolean, media: AgentMedia[], sources: AgentSource[]) => void,
		repoOf: (cwd: string) => Promise<Repo | null> = githubRepoOf,
	) {
		this.path = path;
		this.#lock = join(dirname(path), `.${basename(path)}.lock`);
		this.#dir = artifactsDir(path);
		this.#own = new FoldedFile(path, () => new MediaFold(agentId));
		this.#repoOf = repoOf;
		// The one check a read still in flight at `close` meets, whichever await it was on.
		this.#emit = (...args) => {
			if (!this.#closed) emit(...args);
		};
	}

	get loaded(): boolean {
		return this.#loaded;
	}

	/** Ordered by {@link newestMediaFirst}. */
	get media(): AgentMedia[] {
		return this.#media;
	}

	/** Oldest first. */
	get sources(): AgentSource[] {
		return this.#sources;
	}

	/** Whether a change at `changedPath` can add to this tree: its file, that file's lock sidecar, or anything under its artifacts directory. */
	covers(changedPath: string): boolean {
		return changedPath === this.path || changedPath === this.#lock || isInside(changedPath, this.#dir);
	}

	/** Read what the change at `changedPath` appended: the tree's own file, and the subagent files when it is under the artifacts directory. */
	poke(changedPath: string): void {
		if (this.#closed) return;
		if (changedPath !== this.path && changedPath !== this.#lock) this.#subagentsChanged = true;
		this.#reads.poke();
	}

	/** Stops emitting: a read still in flight and every later poke are ignored; the tree's owner drops it to release what it read. */
	close(): void {
		this.#closed = true;
	}

	async #read(): Promise<void> {
		const subagents = this.#subagentsChanged;
		this.#subagentsChanged = false;
		if (subagents) {
			for (const path of await subagentFiles(this.path)) {
				if (!this.#subagents.has(path)) this.#subagents.set(path, new FoldedFile(path, () => new MediaFold(basename(path, ".jsonl"))));
			}
		}
		const files = subagents ? [this.#own, ...this.#subagents.values()] : [this.#own];
		// Each file's images, named files, and sources it added, or `null` when it was rewritten and they start over.
		const reads = await Promise.all(
			files.map(async file => {
				const media = file.fold.media.length;
				const named = file.fold.named.length;
				const sources = file.fold.sources.length;
				const { restarted } = await file.read();
				return restarted ? null : { media: file.fold.media.slice(media), named: file.fold.named.slice(named), sources: file.fold.sources.slice(sources) };
			}),
		);
		if (this.#loaded && !reads.includes(null)) {
			const added = await this.#admit(
				reads.flatMap(read => read?.media ?? []),
				reads.flatMap(read => read?.named ?? []),
			);
			const sources = await this.#admitSources(reads.flatMap(read => read?.sources ?? []));
			if (added.length === 0 && sources.length === 0) return;
			this.#media = merge(this.#media, added);
			this.#sources = [...this.#sources, ...sources];
			this.#emit(false, added, sources);
			return;
		}
		const folds = [this.#own, ...this.#subagents.values()].map(file => file.fold);
		this.#paths.clear();
		const media = await this.#admit(
			folds.flatMap(fold => fold.media),
			folds.flatMap(fold => fold.named),
		);
		this.#urls.clear();
		this.#loaded = true;
		this.#media = media;
		this.#sources = await this.#admitSources(folds.flatMap(fold => fold.sources));
		this.#emit(true, media, this.#sources);
	}

	/** `sources` at their addresses, oldest first, each URL once: its oldest entry here, and none for a URL the list already holds or a page in no known repository. */
	async #admitSources(sources: FoldSource[]): Promise<AgentSource[]> {
		const urls = await Promise.all(sources.map(({ target }) => (typeof target === "string" ? target : this.#pageUrl(target))));
		return sources
			.flatMap(({ target: _, ...facts }, index) => {
				const url = urls[index];
				return url ? [{ url, ...facts }] : [];
			})
			.sort((a, b) => a.at - b.at)
			.filter(source => {
				if (this.#urls.has(source.url)) return false;
				this.#urls.add(source.url);
				return true;
			});
	}

	async #pageUrl({ cwd, path }: RepoPage): Promise<string | null> {
		const repo = await this.#repoOf(cwd);
		return repo ? `https://github.com/${repo.owner}/${repo.repo}/${path}` : null;
	}

	/**
	 * `returned` and the `named` files the session wrote, as entries newest first, each path once: its oldest entry here,
	 * and none for a path the list already holds.
	 */
	async #admit(returned: AgentMedia[], named: NamedFile[]): Promise<AgentMedia[]> {
		const fresh = named.filter(file => !this.#paths.has(file.path));
		const written = await Promise.all(fresh.map(file => this.#written(file)));
		const files = fresh.filter((_, index) => written[index]).map((file): AgentMedia => ({ ...file, src: mediaUrl(file.path) }));
		return [...returned, ...files]
			.sort((a, b) => a.at - b.at)
			.filter(item => {
				if (item.path === null) return true;
				if (this.#paths.has(item.path)) return false;
				this.#paths.add(item.path);
				return true;
			})
			.sort(newestMediaFirst);
	}

	/** Whether the session wrote `file`: a regular file modified at or after the tree's own session started. */
	#written(file: NamedFile): Promise<boolean> {
		const checked = this.#checks.get(file.path);
		if (checked && checked.at >= file.at) return checked.written;
		const start = this.#own.fold.start;
		if (start === null) return Promise.resolve(false);
		const written = stat(file.path).then(
			found => found.isFile() && found.mtimeMs >= start,
			() => false,
		);
		this.#checks.set(file.path, { at: Date.now(), written });
		return written;
	}
}
