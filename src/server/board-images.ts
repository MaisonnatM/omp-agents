/** The images Board messages show: saved as files, since the Board's log keeps text only, and named in the text by path. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { parseImages } from "../shared/sessions";
import { checked } from "./http";
import type { RouteKit, Routes } from "./route-kit";

const EXTENSIONS: Readonly<Record<string, string>> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

/** Saves `bytes` in `dir` under their content's hash, so the same image saved twice is one file; answers its path. */
async function saveImage(dir: string, bytes: Uint8Array, extension: string): Promise<string> {
	await mkdir(dir, { recursive: true });
	const path = join(dir, `${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}.${extension}`);
	await writeFile(path, bytes);
	return path;
}

/** `PUT /api/board/images`: `{ images }` saved in `dir` under their content's hash; answers `{ paths }`, one per image, in order. */
export function boardImageRoutes({ write }: RouteKit, dir: string): Routes {
	const save = write(
		body => checked(parseImages((body as { images?: unknown } | null)?.images), "Expected { images } of PNG, JPEG, GIF, or WebP images in base64"),
		async images => ({ paths: await Promise.all(images.map(({ data, mimeType }) => saveImage(dir, Buffer.from(data, "base64"), EXTENSIONS[mimeType]!))) }),
	);
	return { "/api/board/images": { PUT: save } };
}

/** A Markdown image whose address is an absolute or `~/` path to an image file, written bare or in `<>`. */
const LOCAL_IMAGE = /(!\[[^\]]*\]\()(<?)((?:\/|~\/)[^)>\n]*?\.(?:png|jpe?g|gif|webp))(>?\))/gi;

/**
 * `text` with each image it shows from a file on this computer copied into `dir` and named there instead. A session's
 * screenshots sit in its worktree's ignored folders, which a later round or a worktree cleanup deletes, while the Board
 * thread shows the message for good. An image that cannot be read keeps its path.
 */
export async function keepBoardImages(text: string, dir: string): Promise<string> {
	const kept = new Map<string, string>();
	for (const [, , , path] of text.matchAll(LOCAL_IMAGE)) {
		if (kept.has(path!) || path!.startsWith(`${dir}/`)) continue;
		const bytes = await readFile(path!.startsWith("~/") ? join(homedir(), path!.slice(2)) : path!).catch(() => null);
		if (bytes) kept.set(path!, await saveImage(dir, bytes, extname(path!).slice(1).toLowerCase()));
	}
	if (kept.size === 0) return text;
	return text.replace(LOCAL_IMAGE, (whole, open: string, lt: string, path: string, close: string) => {
		const saved = kept.get(path);
		return saved ? `${open}${lt}${saved}${close}` : whole;
	});
}
