// Which accepted decision records govern a file, and the note an agent gets the first time it changes one in a session.
// A record names the files it covers in its `governs:` frontmatter, as repository-relative paths or `Bun.Glob` globs.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

/** Where records live in a repository, in the `decision-records` skill's order: its own directory, then the usual ADR ones. */
export const RECORD_DIRS = ["docs/decisions", "decisions", "docs/adr", "doc/adr"];

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const GLOB_CHARS = /[*?[{]/;

/** A record as the note needs it: `path` is repository-relative, such as `docs/decisions/<name>.md`. */
export interface GoverningRecord {
	name: string;
	title: string;
	status: string | null;
	path: string;
	governs: Bun.Glob[];
}

/** One record from its file's text; a file with broken or missing frontmatter governs nothing. */
export function parseRecord(path: string, text: string): GoverningRecord {
	const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
	const block = FRONTMATTER.exec(text);
	let fields: Record<string, unknown> = {};
	try {
		const parsed: unknown = block ? Bun.YAML.parse(block[1] ?? "") : null;
		if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) fields = parsed as Record<string, unknown>;
	} catch {}
	const heading = /^# (.+)$/m.exec(block ? text.slice(block[0].length) : text);
	const governs = fields.governs == null ? [] : Array.isArray(fields.governs) ? fields.governs.map(String) : [String(fields.governs)];
	return {
		name,
		title: heading?.[1]?.trim() ?? name,
		status: typeof fields.status === "string" ? fields.status : null,
		path,
		governs: governs.map(glob => new Bun.Glob(glob.replace(/^\.\//, ""))),
	};
}

/** The accepted records whose `governs` matches `rel`, a repository-relative path with `/` separators. */
export const governing = (records: GoverningRecord[], rel: string) => records.filter(record => record.status === "accepted" && record.governs.some(glob => glob.match(rel)));

/** The repository `file` is in: the nearest directory holding `.git`, a linked worktree's file included; `null` outside git. */
export function repoRoot(file: string): string | null {
	for (let dir = dirname(file); ; dir = dirname(dir)) {
		if (existsSync(join(dir, ".git"))) return dir;
		if (dirname(dir) === dir) return null;
	}
}

/** Each repository's records, read again only once its records directory's mtime moves, as adding, removing, or renaming a record does. */
export class RecordCache {
	private readonly byRoot = new Map<string, { dir: string; mtimeMs: number; records: GoverningRecord[] }>();

	/** The records of the repository at `root`, or none when it has no records directory. */
	at(root: string): GoverningRecord[] {
		for (const rel of RECORD_DIRS) {
			const dir = join(root, rel);
			let mtimeMs: number;
			try {
				const stats = statSync(dir);
				if (!stats.isDirectory()) continue;
				mtimeMs = stats.mtimeMs;
			} catch {
				continue;
			}
			const cached = this.byRoot.get(root);
			if (cached?.dir === dir && cached.mtimeMs === mtimeMs) return cached.records;
			const records = readdirSync(dir)
				.filter(file => file.endsWith(".md") && file.toLowerCase() !== "readme.md")
				.sort()
				.map(file => parseRecord(`${rel}/${file}`, readFileSync(join(dir, file), "utf8")));
			this.byRoot.set(root, { dir, mtimeMs, records });
			return records;
		}
		this.byRoot.delete(root);
		return [];
	}
}

/** The note for `rel`, the file the agent changed, listing `records`. */
export function noteFor(rel: string, records: GoverningRecord[]): string {
	return [
		`Decision records covering ${rel}:`,
		...records.map(record => `- ${record.title} (${record.path})`),
		"Read them before changing the behavior they cover; to change a decision, write a new record that supersedes it rather than contradicting it.",
	].join("\n");
}

/** The absolute files a successful `edit`, `write`, or `ast_edit` call changed: paths, hashline `[path#TAG]` headers, and `ast_edit`'s plain file paths, not its globs or directories. */
export function changedFiles(tool: string, input: Record<string, unknown>, cwd: string): string[] {
	const paths: string[] = [];
	if (typeof input.path === "string") paths.push(input.path);
	if (tool === "edit" && typeof input.input === "string") for (const match of input.input.matchAll(/^\[(.+)#[0-9A-Fa-f]{4}\]$/gm)) if (match[1]) paths.push(match[1]);
	if (tool === "ast_edit" && Array.isArray(input.paths)) for (const path of input.paths) if (typeof path === "string" && !GLOB_CHARS.test(path)) paths.push(path);
	const home = process.env.HOME;
	return paths
		.filter(path => !path.includes("://"))
		.map(path => resolve(cwd, home ? path.replace(/^~(?=\/)/, home) : path))
		.filter(file => tool !== "ast_edit" || statSync(file, { throwIfNoEntry: false })?.isFile());
}

/** One session's notes: each file is checked once and each record announced once. */
export class DecisionNotes {
	private readonly checked = new Set<string>();
	private readonly announced = new Set<string>();

	constructor(private readonly cache = new RecordCache()) {}

	/** The note for the files among `files` that accepted records govern and this session has not been told about, or `undefined`. */
	note(files: string[]): string | undefined {
		const notes: string[] = [];
		for (const file of files) {
			if (this.checked.has(file)) continue;
			this.checked.add(file);
			const root = repoRoot(file);
			if (!root) continue;
			const rel = relative(root, file).split(sep).join("/");
			const fresh = governing(this.cache.at(root), rel).filter(record => !this.announced.has(`${root}\0${record.name}`));
			if (fresh.length === 0) continue;
			for (const record of fresh) this.announced.add(`${root}\0${record.name}`);
			notes.push(noteFor(rel, fresh));
		}
		return notes.length > 0 ? notes.join("\n\n") : undefined;
	}
}
