/**
 * Text arms for `run.ts`: each arm runs the task at its base with the repository's agent-facing text cut down, so a set
 * measures what the text earns. Every text arm, the full one included, starts from one squashed commit with no history,
 * so no arm can read text another arm removed from `git log -p` or a dangling object.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { git, jsonLines } from "./replay";

/**
 * What one text arm changes at the base: files to delete, by glob, the root `AGENTS.md` to write, or null to keep it,
 * and whether the run loads skills, the user's and the repository's.
 */
export interface TextProfile {
	remove: string[];
	agents: string | null;
	skills: boolean;
}

/** `{ "<arm name>": TextProfile }`, in run order. */
export function readTextArms(file: string): { name: string; text: TextProfile }[] {
	const parsed = JSON.parse(readFileSync(file, "utf8")) as Record<string, TextProfile>;
	return Object.entries(parsed).map(([name, text]) => ({ name, text }));
}

/** The docs `src/docs.test.ts` checks for dangling paths and links. */
const CHECKED_DOCS = ["*.md", "docs/**/*.md"];
const LINK = /\[([^\]]*)\]\((?![a-z][a-z0-9+.-]*:)([^)#\s]*)(?:#[^)\s]+)?\)/g;
const CODE_PATH = /`([^`\s*<>{}]+)`/g;

/**
 * Turns every link to a removed file into its label and every backticked path that no longer exists under `root`
 * because of the removal into plain text, so the docs that stay pass `src/docs.test.ts` and an arm differs from the full
 * one only by the removed text and the pointers to it.
 */
export function unlinkRemoved(text: string, file: string, removed: Set<string>, root: string): string {
	const gone = (path: string) =>
		(removed.has(path) || [...removed].some(entry => entry.startsWith(`${path.replace(/\/$/, "")}/`))) && !existsSync(join(root, path));
	return text
		.replace(LINK, (link, label: string, target: string) => (target && removed.has(normalize(join(dirname(file), target))) ? label : link))
		.replace(CODE_PATH, (span, path: string) => (gone(path.replace(/[:#].*$/, "")) ? path : span));
}

/** Applies `profile` to the clone and squashes it to one commit; returns that commit, the run's new base. */
export function applyText(clone: string, profile: TextProfile): string {
	const removed = new Set(profile.remove.flatMap(glob => [...new Bun.Glob(glob).scanSync({ cwd: clone, dot: true })]));
	// Files only: an emptied folder stays on disk, untracked, for code that lists it, such as the decision-records check.
	for (const file of removed) rmSync(join(clone, file));
	if (profile.agents !== null) writeFileSync(join(clone, "AGENTS.md"), profile.agents);
	if (removed.size > 0) {
		for (const file of CHECKED_DOCS.flatMap(glob => [...new Bun.Glob(glob).scanSync({ cwd: clone })])) {
			const path = join(clone, file);
			const before = readFileSync(path, "utf8");
			const after = unlinkRemoved(before, file, removed, clone);
			if (after !== before) writeFileSync(path, after);
		}
	}
	const who = ["-c", "user.name=dev", "-c", "user.email=dev@localhost"];
	git(clone, "checkout", "--quiet", "--orphan", "base");
	git(clone, "add", "-A");
	git(clone, ...who, "commit", "--quiet", "--no-verify", "-m", "Initial commit");
	// Detached, as `prepare` leaves a plain run's clone: on a branch named `main`, the user's global rules send the run to a
	// worktree outside the clone, where the hidden check never sees its change.
	git(clone, "checkout", "--quiet", "--detach");
	git(clone, "branch", "--quiet", "-D", "base");
	git(clone, "reflog", "expire", "--expire=now", "--all");
	git(clone, "gc", "--quiet", "--prune=now");
	return git(clone, "rev-parse", "HEAD").trim();
}

/** One file-touching tool call of a run, with its path relative to the clone when it points inside it. */
export interface Touch {
	tool: string;
	path: string;
}

const ARGUMENT_PATHS = ["path", "file", "file_path", "paths"];

/**
 * Every path the run's agents and subagents named in a tool call: `read`, `grep`, `glob`, `edit`, `write` paths, and
 * every repository-looking path in a `bash` command, made relative to `clone`. Tells which docs a run opened, as opposed
 * to those that only sat in its system prompt.
 */
export function touches(sessions: string, clone: string): Touch[] {
	const found: Touch[] = [];
	const relative = (path: string) => path.replace(`${clone}/`, "").replace(/^\.\//, "").replace(/:[^/]*$/, "");
	for (const name of new Bun.Glob("**/*.jsonl").scanSync(sessions)) {
		for (const entry of jsonLines(join(sessions, name))) {
			const message = entry.message as { role?: string; content?: { type?: string; name?: string; arguments?: unknown }[] } | undefined;
			if (entry.type !== "message" || message?.role !== "assistant") continue;
			for (const part of message.content ?? []) {
				if (part.type !== "toolCall" || !part.name) continue;
				const args = (typeof part.arguments === "string" ? JSON.parse(part.arguments) : part.arguments) as Record<string, unknown>;
				if (part.name === "bash") {
					for (const [path] of String(args.command ?? "").matchAll(/[\w./~-]*\.(?:md|mdc)\b/g)) found.push({ tool: "bash", path: relative(path) });
					continue;
				}
				for (const key of ARGUMENT_PATHS) {
					const value = args[key];
					for (const each of typeof value === "string" ? value.split(";") : []) found.push({ tool: part.name, path: relative(each.trim()) });
				}
				if (part.name === "edit" && typeof args.input === "string") {
					for (const [, path] of args.input.matchAll(/^\[([^\]#]+)#/gm)) found.push({ tool: "edit", path: relative(path!) });
				}
			}
		}
	}
	return found;
}
