/**
 * Which tier of a change each file falls in: source, test, or generated. The server orders a pull request's files by
 * tier, and the page heads each tier and counts a change's size over its sources alone.
 */

export type Tier = "source" | "test" | "generated";

const GENERATED_NAMES = new Set(["pnpm-lock.yaml", "yarn.lock", "package-lock.json", "bun.lock", "bun.lockb", "Cargo.lock", "go.sum", "composer.lock", "Gemfile.lock"]);
const GENERATED_DIRECTORIES = new Set(["__snapshots__", "__generated__", "dist", "build", "vendor"]);
const TEST_DIRECTORIES = new Set(["__tests__", "tests", "test"]);

export function fileTier(path: string): Tier {
	const segments = path.split("/");
	const name = segments.at(-1) ?? "";
	const directories = segments.slice(0, -1);
	if (GENERATED_NAMES.has(name) || /(?:\.snap|\.min\.js|\.min\.css)$|\.generated\./.test(name) || directories.some(segment => GENERATED_DIRECTORIES.has(segment))) return "generated";
	return /\.(?:test|spec)\./.test(name) || directories.some(segment => TEST_DIRECTORIES.has(segment)) ? "test" : "source";
}

export interface TierGroup<T> {
	tier: Tier;
	files: T[];
}

/** `files` cut into runs of one tier, in their order; ordered files make one run per tier. */
export function tierGroups<T extends { path: string }>(files: readonly T[]): TierGroup<T>[] {
	const groups: TierGroup<T>[] = [];
	for (const file of files) {
		const tier = fileTier(file.path);
		const last = groups.at(-1);
		if (last?.tier === tier) last.files.push(file);
		else groups.push({ tier, files: [file] });
	}
	return groups;
}

export interface TierHead {
	tier: Tier;
	size: number;
}

/** The path that opens each of `groups`, with its tier and how many files it holds; none for a single tier, which needs no heading. */
export function tierHeads(groups: readonly TierGroup<{ path: string }>[]): ReadonlyMap<string, TierHead> {
	return new Map(groups.length > 1 ? groups.map(group => [group.files[0]!.path, { tier: group.tier, size: group.files.length }]) : []);
}

export interface Lines {
	added: number;
	removed: number;
}

/** The lines `files` add and remove: in their source tier alone, leaving out tests, lockfiles and generated files, and in all of them. */
export function sourceLines(files: readonly { path: string; added: number | null; removed: number | null }[]): { source: Lines; all: Lines } {
	const source = { added: 0, removed: 0 };
	const all = { added: 0, removed: 0 };
	for (const file of files) {
		const added = file.added ?? 0;
		const removed = file.removed ?? 0;
		all.added += added;
		all.removed += removed;
		if (fileTier(file.path) !== "source") continue;
		source.added += added;
		source.removed += removed;
	}
	return { source, all };
}

/** A pull request's size over its source tier: the lines its source files add and remove, how many source files it changes, and how many tests, lockfiles and generated files it leaves out. */
export interface SourceSize extends Lines {
	files: number;
	others: number;
}

export function sourceSize(files: readonly { path: string; additions: number; deletions: number }[]): SourceSize {
	const size = { added: 0, removed: 0, files: 0, others: 0 };
	for (const file of files) {
		if (fileTier(file.path) !== "source") {
			size.others++;
			continue;
		}
		size.files++;
		size.added += file.additions;
		size.removed += file.deletions;
	}
	return size;
}
