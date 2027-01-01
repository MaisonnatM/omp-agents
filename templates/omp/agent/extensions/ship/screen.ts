import { editedPaths, globsOf, mayChangeFiles } from "./checks";
import { type ToolRun, toolRuns } from "./runs";

/** Whether a tool call looked at a page on screen: a screenshot tool, a `read` of an image, or a bash or eval run of `browse.ts` or a screenshot. */
export function looksOnScreen(name: string, input: Record<string, unknown>): boolean {
	if (/screenshot/i.test(name)) return true;
	if (name === "read") return typeof input.path === "string" && /\.(?:png|jpe?g|webp|gif)(?::|$)/i.test(input.path);
	const script = name === "bash" ? input.command : name === "eval" ? input.code : undefined;
	return typeof script === "string" && /\bbrowse\.ts\b|screenshot/i.test(script);
}

/** The image file a `read` call opened, without its `:` line selector, or `undefined` for any other call. */
function imageRead(name: string, input: Record<string, unknown>): string | undefined {
	if (name !== "read" || typeof input.path !== "string") return undefined;
	return /^(.*\.(?:png|jpe?g|webp|gif))(?::.*)?$/i.exec(input.path)?.[1];
}

/** Whether `path` is a test or a mock handler, which never counts as a UI file: a `.test.`, `.spec.`, or `.msw.` file, or a file under `__tests__/`, `e2e/`, `mocks/`, `__mocks__/`, or `msw/`. */
function testOrMock(path: string): boolean {
	return /(?:^|\/)(?:__tests__|e2e|__mocks__|mocks|msw)\//.test(path) || /\.(?:test|spec|msw)\.[^/]+$/.test(path);
}

/** Every string inside a tool call's arguments. */
function strings(value: unknown): string[] {
	if (typeof value === "string") return [value];
	if (Array.isArray(value)) return value.flatMap(strings);
	if (value !== null && typeof value === "object") return Object.values(value).flatMap(strings);
	return [];
}

/**
 * Whether `run` may have changed a UI file: a call `mayChangeFiles` accepts that targets a path, not a test or mock, that one of `globs`
 * matches, absolute or relative. An edit or write targets the files it names, never those its text mentions; any other call, every path in its arguments.
 */
function touchesUi(run: ToolRun, globs: Bun.Glob[]): boolean {
	if (!mayChangeFiles(run)) return false;
	const targets = run.name === "task" ? [] : editedPaths(run.input);
	return (targets.length > 0 ? targets : strings(run.input)).some(text => (text.match(/[\w@~./-]*[\w@~-]/g) ?? []).some(token => {
		if (testOrMock(token)) return false;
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
 * An image read before that call shows the page as it was, so reading it again counts only once a later call names its file, as one that takes it again does.
 */
export function seenOnScreen(entries: Parameters<typeof toolRuns>[0], paths: string): boolean {
	const globs = globsOf(paths);
	let seen = false;
	const read = new Set<string>();
	let stale = new Set<string>();
	for (const run of toolRuns(entries)) {
		const image = imageRead(run.name, run.input);
		if (touchesUi(run, globs)) {
			seen = false;
			stale = new Set(read);
		} else if (image !== undefined) {
			if (run.ok && !stale.has(image)) seen = true;
			if (run.ok) read.add(image);
		} else {
			if (stale.size > 0) {
				const text = strings(run.input).join("\n");
				for (const path of stale) if (text.includes(path.split("/").pop() ?? path)) stale.delete(path);
			}
			if (run.ok && looksOnScreen(run.name, run.input)) seen = true;
		}
	}
	return seen;
}

/** The files of `files`, tests and mocks aside, that `paths`, the text of `.omp/ui-paths`, matches; none without the file. */
export function uiFilesOf(paths: string | undefined, files: string[]): string[] {
	if (paths === undefined) return [];
	const globs = globsOf(paths);
	return files.filter(file => !testOrMock(file) && globs.some(glob => glob.match(file)));
}

/** Why `action` may not go ahead when the session has not looked on screen since its last UI edit, as `seenOnScreen` decides, or `undefined` when the branch changes no file of `uiFiles`. */
export function unseenRefusal(action: string, uiFiles: string[]): string | undefined {
	if (uiFiles.length === 0) return undefined;
	const named = uiFiles.slice(0, 5).map(file => `\`${file}\``).join(", ");
	const more = uiFiles.length > 5 ? ` and ${uiFiles.length - 5} more` : "";
	return `${action}: the branch changes ${named}${more}, which \`.omp/ui-paths\` matches, and this session has not looked at the change on screen since it last edited a UI file. To lift this gate, serve the change with the repository's own dev or smoke server, screenshot each changed page with its own script, such as \`bun scripts/browse.ts <url>\` (or the headless-browser skill), and \`read\` each screenshot. Take a before screenshot on the base branch and an after one in the same state and size, and attach both to your reply. A screenshot tool call, a \`read\` of a png, jpg, webp, or gif image, or a bash run of \`browse.ts\` after your last edit of a UI file lifts the gate; editing one again sets it back. Reading again a screenshot you read before that edit does not lift it, since it shows the page as it was: take it again first. Then retry.`;
}
