import { EDIT_TOOLS, type ToolRun, toolRuns } from "./checks";
import { globsOf } from "./publish";

/** Whether a tool call looked at a page on screen: a screenshot tool, a `read` of an image, or a bash or eval run of `browse.ts` or a screenshot. */
export function looksOnScreen(name: string, input: Record<string, unknown>): boolean {
	if (/screenshot/i.test(name)) return true;
	if (name === "read") return typeof input.path === "string" && /\.(?:png|jpe?g|webp|gif)(?::|$)/i.test(input.path);
	const script = name === "bash" ? input.command : name === "eval" ? input.code : undefined;
	return typeof script === "string" && /\bbrowse\.ts\b|screenshot/i.test(script);
}

/** Every string inside a tool call's arguments. */
function strings(value: unknown): string[] {
	if (typeof value === "string") return [value];
	if (Array.isArray(value)) return value.flatMap(strings);
	if (value !== null && typeof value === "object") return Object.values(value).flatMap(strings);
	return [];
}

/** Whether `run` may have changed a UI file: an edit, write, or other file-changing call that succeeded, or any `task`, whose arguments name a path one of `globs` matches, absolute or relative. */
function touchesUi(run: ToolRun, globs: Bun.Glob[]): boolean {
	if (!EDIT_TOOLS[run.name] || (!run.ok && run.name !== "task")) return false;
	return strings(run.input).some(text => (text.match(/[\w@~./-]*[\w@~-]/g) ?? []).some(token => {
		const parts = token.split("/");
		return parts.some((_, i) => {
			const path = parts.slice(i).join("/");
			return path !== "" && globs.some(glob => glob.match(path));
		});
	}));
}

/**
 * Whether the session's `entries` show a page looked at on screen, by a call `looksOnScreen` accepts that succeeded,
 * after the last call that may have changed a file `paths`, the text of `.omp/ui-paths`, matches; with no such call, any look counts.
 */
export function seenOnScreen(entries: Parameters<typeof toolRuns>[0], paths: string): boolean {
	const globs = globsOf(paths);
	let seen = false;
	for (const run of toolRuns(entries)) {
		if (touchesUi(run, globs)) seen = false;
		else if (run.ok && looksOnScreen(run.name, run.input)) seen = true;
	}
	return seen;
}

/** The files of `files` that `paths`, the text of `.omp/ui-paths`, matches; none without the file. */
export function uiFilesOf(paths: string | undefined, files: string[]): string[] {
	if (paths === undefined) return [];
	const globs = globsOf(paths);
	return files.filter(file => globs.some(glob => glob.match(file)));
}

/** Why `action` may not go ahead when the session has not looked on screen since its last UI edit, as `seenOnScreen` decides, or `undefined` when the branch changes no file of `uiFiles`. */
export function unseenRefusal(action: string, uiFiles: string[]): string | undefined {
	if (uiFiles.length === 0) return undefined;
	const named = uiFiles.slice(0, 5).map(file => `\`${file}\``).join(", ");
	const more = uiFiles.length > 5 ? ` and ${uiFiles.length - 5} more` : "";
	return `${action}: the branch changes ${named}${more}, which \`.omp/ui-paths\` matches, and this session has not looked at the change on screen since it last edited a UI file. To lift this gate, serve the change (in omp-agents, \`bun scripts/smoke-server.ts --port <port>\` serves this checkout on a fixture), screenshot each changed page with \`bun scripts/browse.ts <url>\` (or the headless-browser skill), and \`read\` each screenshot. Take a before screenshot on the base branch and an after one in the same state and size, and attach both to your reply. A screenshot tool call, a \`read\` of a png, jpg, webp, or gif image, or a bash run of \`browse.ts\` after your last edit of a UI file lifts the gate; editing one again sets it back. Then retry.`;
}
