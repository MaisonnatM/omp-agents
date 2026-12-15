/**
 * Checks a directory of decision records against the rules in this skill's `SKILL.md`.
 *
 *   bun check.ts [directory]   (default: docs/decisions; run from the repository root)
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const STATUSES = ["proposed", "accepted", "rejected", "deprecated", "superseded"];
/** Records that still guide the code, so every path and name they cite must still exist. */
const CURRENT = ["proposed", "accepted"];
/** A backticked path from the repository root, such as `web/app.tsx`; spaces, globs, and `<placeholders>` never match. */
const REPO_PATH = /`((?:src|web|desktop|scripts|templates|docs)\/[^`\s*<>{}]*)`/g;
/** "`Name` in `path/to/file.ext`": the name must still occur in that file; for `A.b`, its last segment. */
const NAMED_IN = /`([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)` in `((?:src|web|desktop|scripts|templates|docs)\/[^`\s*<>{}]*)`/g;
const SLUG = "[a-z0-9]+(?:-[a-z0-9]+)*";
const DATED = new RegExp(`^(\\d{4}-\\d{2}-\\d{2})-${SLUG}\\.md$`);
/** Records a repository numbered before it adopted dated names keep their names. */
const NUMBERED = new RegExp(`^\\d{4}-${SLUG}\\.md$`);
const FRONTMATTER = /^---\n([\s\S]*?)\n---\n+/;

interface Fields {
	status?: unknown;
	date?: unknown;
	"decision-makers"?: unknown;
	supersedes?: unknown;
	"superseded-by"?: unknown;
	governs?: unknown;
	coexists?: unknown;
}

const names = (value: unknown): string[] => (value == null ? [] : Array.isArray(value) ? value.map(String) : [String(value)]);

/** Whether `glob`, a path or `Bun.Glob` pattern from `root`, matches at least one file. */
function matchesAFile(glob: string, root: string): boolean {
	for (const _ of new Bun.Glob(glob).scanSync({ cwd: root, onlyFiles: true })) return true;
	return false;
}

/** Each repository path, or name in a repository file, that `text` cites outside code fences and `root` no longer holds. */
function deadNames(text: string, root: string): string[] {
	let fenced = false;
	return text.split("\n").flatMap((line, i) => {
		const fence = line.trimStart().startsWith("```");
		if (fence) fenced = !fenced;
		if (fence || fenced) return [];
		const found: string[] = [];
		for (const [, path] of line.matchAll(REPO_PATH)) {
			if (!existsSync(join(root, path.replace(/:\d+(?:-\d+)?$/, "")))) found.push(`line ${i + 1}: \`${path}\` does not exist`);
		}
		for (const [, name, path] of line.matchAll(NAMED_IN)) {
			const file = join(root, path.replace(/:\d+(?:-\d+)?$/, ""));
			if (!existsSync(file) || statSync(file).isDirectory()) continue;
			const word = (name.split(".").pop() as string).replaceAll("$", "\\$");
			if (!new RegExp(`(?<![\\w$])${word}(?![\\w$])`).test(readFileSync(file, "utf8"))) found.push(`line ${i + 1}: \`${name}\` is not in ${path}`);
		}
		return found;
	});
}

/** Every rule a record in `dir` breaks, one line each, naming the file; `root` is the repository root its paths start from. */
export function checkDecisions(dir: string, root = process.cwd()): string[] {
	const files = readdirSync(dir).filter(file => file.endsWith(".md")).sort();
	const records = new Map<string, Fields>();
	const problems: string[] = [];
	for (const file of files) {
		const say = (problem: string) => problems.push(`${file}: ${problem}`);
		const dated = DATED.exec(file);
		if (!dated && !NUMBERED.test(file)) say("name it YYYY-MM-DD-slug.md, with a lowercase slug");
		const text = readFileSync(join(dir, file), "utf8");
		const front = FRONTMATTER.exec(text);
		if (!front) {
			say("starts with no --- frontmatter");
			continue;
		}
		const fields = (Bun.YAML.parse(front[1] ?? "") ?? {}) as Fields;
		records.set(file.slice(0, -3), fields);
		if (!STATUSES.includes(String(fields.status))) say(`status is ${String(fields.status)}, not one of ${STATUSES.join(", ")}`);
		const date = fields.date instanceof Date ? fields.date.toISOString().slice(0, 10) : String(fields.date);
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) say("date is not YYYY-MM-DD");
		else if (dated && dated[1] !== date) say(`date ${date} differs from the file name's ${dated[1]}`);
		if (names(fields["decision-makers"]).join("").trim() === "") say("decision-makers names no one");
		if (!text.slice(front[0].length).startsWith("# ")) say("has no # title right after the frontmatter");
		if ((fields.status === "superseded") !== (names(fields["superseded-by"]).length > 0)) say("status superseded and superseded-by go together");
		if (CURRENT.includes(String(fields.status))) {
			for (const dead of deadNames(text, root)) say(`${dead}; name what replaced it, or supersede or deprecate the record`);
			const governs = names(fields.governs);
			if (governs.length === 0) say("governs names no file; list the paths or globs of the files this decision covers");
			for (const glob of governs) if (!matchesAFile(glob, root)) say(`governs \`${glob}\` matches no file; fix governs, or deprecate the record`);
		}
	}
	for (const [name, fields] of records) {
		for (const newer of names(fields["superseded-by"])) {
			const target = records.get(newer);
			if (!target) problems.push(`${name}.md: superseded-by ${newer}, which does not exist`);
			else if (!names(target.supersedes).includes(name)) problems.push(`${newer}.md: supersedes does not name ${name}, which it replaced`);
		}
		for (const older of names(fields.supersedes)) {
			const target = records.get(older);
			if (!target) problems.push(`${name}.md: supersedes ${older}, which does not exist`);
			else if (!names(target["superseded-by"]).includes(name)) problems.push(`${older}.md: superseded-by does not name ${name}, which replaced it`);
		}
		for (const other of names(fields.coexists)) if (!records.has(other)) problems.push(`${name}.md: coexists ${other}, which does not exist`);
	}
	return problems;
}

if (import.meta.main) {
	const dir = process.argv[2] ?? (["docs/decisions", "decisions", "docs/adr", "doc/adr"].find((d) => existsSync(d)) ?? "docs/decisions");
	const problems = checkDecisions(dir);
	for (const problem of problems) console.log(problem);
	console.log(problems.length === 0 ? `${dir}: every record follows the rules` : `${dir}: ${problems.length} problems`);
	process.exit(problems.length === 0 ? 0 : 1);
}
