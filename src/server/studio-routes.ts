/**
 * A session's **Studio** on disk, under `studio/` in its artifacts directory: one folder per frame, holding its
 * `capture.png`, `frame.json`, `state.json`, and the `takes/<n>-<slug>.html` files the session's agent writes. A frame
 * can be renamed, which `frame.json` keeps, and deleted, which removes its folder and nothing outside it.
 */
import { lstat, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { byTakeNumber, EMPTY_STUDIO_STATE, isStudioCapture, isStudioFrameFacts, isStudioRename, isStudioState, STUDIO_FRAME_ID, STUDIO_TAKE_FILE, type StudioFrame, type StudioFrameFacts, type StudioState, type StudioTake, takeNumber } from "../shared/studio";
import { takeStyleSample } from "../shared/studio-style";
import { artifactsDir } from "../subagents";
import { type ArtifactRoutesEnv, SERVED } from "./artifact-routes";
import { answer, fail } from "./http";
import { packagedResources, shippedFile, sourceDir } from "./resources";
import type { RouteKit, Routes } from "./route-kit";
import { learnStyle } from "./studio-style-store";

/** The Studio's folder of the session whose transcript is `sessionFile`. */
export const studioDir = (sessionFile: string): string => join(artifactsDir(sessionFile), "studio");

/** The Studio folder of `?session=`, or the response refusing it. */
export function studioDirOf(env: ArtifactRoutesEnv, params: URLSearchParams): string | Response {
	const session = params.get("session");
	if (!session) return fail(400, "Expected ?session=");
	const file = env.sessionFileOf(session);
	return file ? studioDir(file) : fail(404, "Session not found");
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === "ENOENT";

async function readJsonFile(path: string): Promise<unknown> {
	try {
		return JSON.parse(await readFile(path, "utf8"));
	} catch (err) {
		if (isMissing(err) || err instanceof SyntaxError) return null;
		throw err;
	}
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

/** A take's name: its first `<title>`, unless that is only `page`, the captured page's own title; else its file name's slug in words. */
export function takeName(html: string, file: string, page: string): string {
	const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, name: string) => ENTITIES[name]!).replace(/\s+/g, " ").trim();
	if (title && title.toLowerCase() !== page.replace(/\s+/g, " ").trim().toLowerCase()) return title;
	const words = file.replace(/^\d+-/, "").replace(/\.html$/, "").replaceAll("-", " ").trim();
	return words ? words[0]!.toUpperCase() + words.slice(1) : file;
}

async function readTakes(folder: string, page: string): Promise<StudioTake[]> {
	let files: string[];
	try {
		files = await readdir(join(folder, "takes"));
	} catch (err) {
		if (isMissing(err)) return [];
		throw err;
	}
	const takes = await Promise.all(
		files.map(async (file): Promise<StudioTake | null> => {
			const number = takeNumber(file);
			return number === null ? null : { file, number, name: takeName(await readFile(join(folder, "takes", file), "utf8"), file, page) };
		}),
	);
	return takes.filter(take => take !== null).sort(byTakeNumber);
}

async function readFrame(dir: string, id: string): Promise<StudioFrame | null> {
	const folder = join(dir, id);
	const facts = await readJsonFile(join(folder, "frame.json"));
	if (!isStudioFrameFacts(facts)) return null;
	const state = await readJsonFile(join(folder, "state.json"));
	return { id, ...facts, state: isStudioState(state) ? state : EMPTY_STUDIO_STATE, takes: await readTakes(folder, facts.title) };
}

/** The frames of the Studio in `dir`, newest first; a folder without a readable `frame.json` is no frame. */
export async function readFrames(dir: string): Promise<StudioFrame[]> {
	let ids: string[];
	try {
		ids = (await readdir(dir, { withFileTypes: true })).filter(entry => entry.isDirectory() && STUDIO_FRAME_ID.test(entry.name)).map(entry => entry.name);
	} catch (err) {
		if (isMissing(err)) return [];
		throw err;
	}
	const frames = await Promise.all(ids.map(id => readFrame(dir, id)));
	return frames.filter(frame => frame !== null).sort((a, b) => b.capturedAt - a.capturedAt);
}

/** A new frame's folder name: its capture time first, so names sort by age, then a random part. */
const newFrameId = (now: number): string => `${now.toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

/** The folder of `?frame=` in the Studio of `?session=`, or the response refusing it; the name's pattern keeps it inside. */
export function frameFolderOf(env: ArtifactRoutesEnv, params: URLSearchParams): string | Response {
	const dir = studioDirOf(env, params);
	if (dir instanceof Response) return dir;
	const frame = params.get("frame") ?? "";
	return STUDIO_FRAME_ID.test(frame) ? join(dir, frame) : fail(400, "Expected ?frame= naming a Studio frame");
}

/** A take's HTML as a frame loads it: in the sandbox an HTML artifact runs in, and never cached, since the agent may write it again. */
export const takeResponse = (html: string): Response =>
	new Response(html, {
		headers: {
			"content-type": SERVED.html.type,
			"content-security-policy": SERVED.html.policy,
			"x-content-type-options": "nosniff",
			"referrer-policy": "no-referrer",
			"cache-control": "no-store",
		},
	});
/** The script each take's page gets, `web/take-guest.ts`: bundled once from the checkout, or the packaged app's bundle. */
const TAKE_GUEST = { source: join(sourceDir, "web", "take-guest.ts"), bundle: "take-guest.js" };

let takeGuest: Promise<string> | undefined;

async function bundleTakeGuest(): Promise<string> {
	const build = await Bun.build({ entrypoints: [TAKE_GUEST.source], target: "browser", format: "iife", minify: true });
	if (!build.success) throw new AggregateError(build.logs, "cannot bundle the take guest");
	return build.outputs[0]!.text();
}

const takeGuestScript = (): Promise<string> => (takeGuest ??= packagedResources ? Bun.file(shippedFile(TAKE_GUEST)).text() : bundleTakeGuest());

/** `html` with the take guest after it, so **Point** picks in it; a `</script` in the bundle cannot end its tag early. */
const withTakeGuest = (html: string, guest: string): string => `${html}\n<script>${guest.replaceAll("</script", "<\\/script")}</script>\n`;

export function studioRoutes(kit: RouteKit, env: ArtifactRoutesEnv): Routes {
	const frameOf = (params: URLSearchParams): string | Response => frameFolderOf(env, params);
	const notFound = (err: unknown): Response | null => (isMissing(err) ? fail(404, "Not in the Studio") : null);
	return {
		"/api/studio": {
			GET: kit.get(params => {
				const dir = studioDirOf(env, params);
				return dir instanceof Response ? dir : answer(async () => ({ dir, frames: await readFrames(dir) }));
			}),
		},
		"/api/studio/capture": {
			GET: kit.media(params => {
				const folder = frameOf(params);
				if (folder instanceof Response) return folder;
				return answer(async () => {
					const file = Bun.file(join(folder, "capture.png"));
					if (!(await file.exists())) return fail(404, "Not in the Studio");
					return new Response(file, { headers: { "content-type": "image/png", "x-content-type-options": "nosniff", "cache-control": "private, max-age=31536000, immutable" } });
				});
			}),
			POST: kit.write(
				(body, params) => {
					const dir = studioDirOf(env, params);
					if (dir instanceof Response) return dir;
					if (!isStudioCapture(body)) return fail(400, "Expected { png, url, title, size: { width, height } }");
					const png = Buffer.from(body.png, "base64");
					if (!PNG_SIGNATURE.every((byte, at) => png[at] === byte)) return fail(400, "The capture is not a PNG");
					return { dir, png, facts: { title: body.title.trim() || body.url, url: body.url, capturedAt: Date.now(), size: body.size } satisfies StudioFrameFacts };
				},
				async ({ dir, png, facts }): Promise<StudioFrame> => {
					const id = newFrameId(facts.capturedAt);
					const folder = join(dir, id);
					await mkdir(join(folder, "takes"), { recursive: true });
					await Promise.all([
						writeFile(join(folder, "capture.png"), png),
						writeFile(join(folder, "frame.json"), JSON.stringify(facts)),
						writeFile(join(folder, "state.json"), JSON.stringify(EMPTY_STUDIO_STATE)),
					]);
					return { id, ...facts, state: EMPTY_STUDIO_STATE, takes: [] };
				},
			),
		},
		"/api/studio/state": {
			PUT: kit.write(
				(body, params) => {
					const folder = frameOf(params);
					if (folder instanceof Response) return folder;
					return isStudioState(body) ? { folder, state: body } : fail(400, "Expected { kept, dropped } naming take files");
				},
				async ({ folder, state }): Promise<StudioState | Response> => {
					if (!isStudioFrameFacts(await readJsonFile(join(folder, "frame.json")))) return fail(404, "Not in the Studio");
					const before = await readJsonFile(join(folder, "state.json"));
					const saved = { kept: state.kept, dropped: [...new Set(state.dropped)] };
					await writeFile(join(folder, "state.json"), JSON.stringify(saved));
					// Keeping a take teaches the Studio's style guide the take's choices.
					if (saved.kept !== null && saved.kept !== (isStudioState(before) ? before.kept : null)) {
						const html = await readFile(join(folder, "takes", saved.kept), "utf8").catch((err: unknown) => (isMissing(err) ? null : Promise.reject(err)));
						if (html !== null) {
							const facts = await readJsonFile(join(folder, "frame.json"));
							await learnStyle(dirname(folder), takeStyleSample(html, takeName(html, saved.kept, isStudioFrameFacts(facts) ? facts.title : "")));
						}
					}
					return saved;
				},
			),
		},
		"/api/studio/frame": {
			PUT: kit.write(
				(body, params) => {
					const folder = frameOf(params);
					if (folder instanceof Response) return folder;
					return isStudioRename(body) ? { folder, name: body.name.trim() } : fail(400, "Expected { name }, not blank");
				},
				async ({ folder, name }): Promise<StudioFrameFacts | Response> => {
					const facts = await readJsonFile(join(folder, "frame.json"));
					if (!isStudioFrameFacts(facts)) return fail(404, "Not in the Studio");
					const renamed = { ...facts, name };
					await writeFile(join(folder, "frame.json"), JSON.stringify(renamed));
					return renamed;
				},
			),
			// Only a real folder holding a frame goes: a link named like a frame is never followed out of the Studio's folder.
			DELETE: kit.write(
				(_body, params) => {
					const folder = frameOf(params);
					return folder instanceof Response ? folder : { folder };
				},
				async ({ folder }): Promise<{ deleted: true } | Response> => {
					const entry = await lstat(folder).catch(err => (isMissing(err) ? null : Promise.reject(err)));
					if (!entry?.isDirectory() || !isStudioFrameFacts(await readJsonFile(join(folder, "frame.json")))) return fail(404, "Not in the Studio");
					await rm(folder, { recursive: true, force: true });
					return { deleted: true };
				},
			),
		},
		"/api/studio/take": {
			GET: kit.media(params => {
				const folder = frameOf(params);
				if (folder instanceof Response) return folder;
				const take = params.get("take") ?? "";
				if (!STUDIO_TAKE_FILE.test(take)) return fail(400, "Expected ?take= naming a take file");
				return answer(async () => takeResponse(withTakeGuest(await readFile(join(folder, "takes", take), "utf8"), await takeGuestScript())), notFound);
			}),
		},
	};
}
