/**
 * What a pull request changes, read from what GitHub already sends with its details: the areas of its source files it
 * touches, the themes its commit headlines name, and how many of its files are tests or generated. No model call.
 */
import { fileTier, type Tier } from "../src/shared/file-tiers";
import type { PullRequestCommit, PullRequestFile } from "../src/shared/github";

/** A directory of source files the pull request changes, and its lines there. */
export interface OutlineArea {
	name: string;
	files: number;
	added: number;
	removed: number;
}

/** Commit headlines of one conventional type, without their prefix, in commit order. */
export interface OutlineTheme {
	label: string;
	headlines: string[];
}

export interface PullRequestOutline {
	areas: OutlineArea[];
	themes: OutlineTheme[];
	tiers: Record<Tier, number>;
}

/** Each conventional commit type's theme, in the order the outline lists them. */
const THEMES: readonly [label: string, types: readonly string[]][] = [
	["Added", ["feat"]],
	["Fixed", ["fix"]],
	["Reworked", ["refactor", "perf", "style", "revert"]],
	["Docs", ["docs"]],
	["Tests", ["test"]],
	["Upkeep", ["chore", "build", "ci", "deps"]],
];
const OTHER = "Changed";
const CONVENTIONAL = /^(\w+)(?:\([^)]*\))?!?:\s*(.+)$/;
const MERGE_COMMIT = /^Merge (?:branch|pull request|remote-tracking branch|commit) /;
/** The most areas the outline names; the rest of the source files count in its tier line. */
const MAX_AREAS = 6;

/** The directory `path` sits in, cut to its first two segments so an area holds a feature rather than one folder. */
function areaOf(path: string): string {
	const directories = path.split("/").slice(0, -1);
	return directories.length === 0 ? "root" : directories.slice(0, 2).join("/");
}

/** The outline of a pull request's `files` and `commits`; merge commits and repeated headlines are left out. */
export function pullRequestOutline(files: readonly Pick<PullRequestFile, "path" | "additions" | "deletions">[], commits: readonly Pick<PullRequestCommit, "headline">[]): PullRequestOutline {
	const tiers: Record<Tier, number> = { source: 0, test: 0, generated: 0 };
	const areas = new Map<string, OutlineArea>();
	for (const file of files) {
		const tier = fileTier(file.path);
		tiers[tier] += 1;
		if (tier !== "source") continue;
		const name = areaOf(file.path);
		const area = areas.get(name) ?? { name, files: 0, added: 0, removed: 0 };
		area.files += 1;
		area.added += file.additions;
		area.removed += file.deletions;
		areas.set(name, area);
	}
	const themes = new Map<string, string[]>();
	const seen = new Set<string>();
	for (const { headline } of commits) {
		if (MERGE_COMMIT.test(headline)) continue;
		const match = CONVENTIONAL.exec(headline);
		const text = match ? match[2]! : headline;
		const shown = text.charAt(0).toUpperCase() + text.slice(1);
		if (seen.has(shown)) continue;
		seen.add(shown);
		const type = match?.[1]?.toLowerCase();
		const label = (type && THEMES.find(([, types]) => types.includes(type))?.[0]) || OTHER;
		const list = themes.get(label);
		if (list) list.push(shown);
		else themes.set(label, [shown]);
	}
	const order = [...THEMES.map(([label]) => label), OTHER];
	return {
		areas: [...areas.values()].sort((a, b) => b.added + b.removed - (a.added + a.removed)).slice(0, MAX_AREAS),
		themes: order.flatMap(label => {
			const headlines = themes.get(label);
			return headlines ? [{ label, headlines }] : [];
		}),
		tiers,
	};
}
