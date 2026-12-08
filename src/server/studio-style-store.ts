/**
 * A **Studio**'s **Style guide** on disk, in its folder beside the frames: `style.md`, which the Style tab shows and
 * edits and every take prompt includes, and `style.json`, every value the Studio ever learned, so a line the user
 * deleted is never added back. Learning and saving run one at a time per Studio, so no write loses another's lines.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { knownOf, mergeStyle, type StyleSample } from "../shared/studio-style";

const queues = new Map<string, Promise<unknown>>();

/** Runs `run` once every earlier call for Studio `dir` settled. */
function serialized<T>(dir: string, run: () => Promise<T>): Promise<T> {
	const next = (queues.get(dir) ?? Promise.resolve()).then(run, run);
	const settled = next.catch(() => {});
	queues.set(dir, settled);
	void settled.then(() => queues.get(dir) === settled && queues.delete(dir));
	return next;
}

async function readOrNull(path: string): Promise<string | null> {
	try {
		return await readFile(path, "utf8");
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw err;
	}
}

/** The style guide of Studio `dir`, `null` before it learned anything. */
export const readStyle = (dir: string): Promise<string | null> => readOrNull(join(dir, "style.md"));

/** Saves `markdown`, the user's edit, as the style guide of Studio `dir`. */
export function saveStyle(dir: string, markdown: string): Promise<void> {
	return serialized(dir, async () => {
		await mkdir(dir, { recursive: true });
		await writeFile(join(dir, "style.md"), markdown);
	});
}

/** Merges `sample` into the style guide of Studio `dir`, and answers the guide. */
export function learnStyle(dir: string, sample: StyleSample): Promise<string | null> {
	return serialized(dir, async () => {
		const [markdown, knownText] = await Promise.all([readStyle(dir), readOrNull(join(dir, "style.json"))]);
		let known: unknown = null;
		try {
			known = knownText === null ? null : JSON.parse(knownText);
		} catch {}
		const merged = mergeStyle(markdown, knownOf(known), sample);
		if (merged.added === 0) return markdown;
		await mkdir(dir, { recursive: true });
		await Promise.all([writeFile(join(dir, "style.md"), merged.markdown), writeFile(join(dir, "style.json"), JSON.stringify(merged.known))]);
		return merged.markdown;
	});
}
