/** Git repositories a test file builds once and copies for each test, since every git process costs about 200 ms to start on Windows. */
import { cpSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Copies the repositories under `template` into `dest`, with the absolute paths git wrote naming the copy. */
export function copyRepos(template: string, dest: string): void {
	cpSync(template, dest, { recursive: true });
	// Git writes a path as given, with forward slashes, or with backslashes escaped in a config value.
	const forms = (path: string) => [path.replaceAll("\\", "\\\\"), path.replaceAll("\\", "/"), path];
	const [from, to] = [forms(template), forms(dest)];
	const visit = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) {
				if (entry.name !== "objects") visit(path);
				continue;
			}
			// The files that hold absolute paths: remote URLs, and the links between a linked worktree and its repository.
			if (!["config", "gitdir", ".git"].includes(entry.name)) continue;
			const text = readFileSync(path, "utf8");
			const moved = from.reduce((out, form, i) => out.replaceAll(form, to[i] as string), text);
			if (moved !== text) writeFileSync(path, moved);
		}
	};
	visit(dest);
}
