/**
 * A take's **Nitpicks** on disk: the `<n>-<slug>.nitpicks.json` the session's agent writes beside the take file in a
 * Studio frame's `takes` folder. The routes list them against the take as it is now, apply or undo a nitpick's patch on
 * the take, record each decision in the same file, and serve the take without and with one nitpick for its preview.
 */
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { STUDIO_TAKE_FILE } from "../shared/studio";
import { isNitpickAction, isStudioNitpickFile, type NitpickAction, nitpickApplies, nitpickSides, nitpicksFile, replaceOnce, type StudioNitpickFile, type StudioReview } from "../shared/studio-nitpicks";
import type { ArtifactRoutesEnv } from "./artifact-routes";
import { answer, fail } from "./http";
import type { RouteKit, Routes } from "./route-kit";
import { frameFolderOf, isMissing, takeResponse } from "./studio-routes";

/** A take's file and its review file, by absolute path. */
interface TakePaths {
	take: string;
	review: string;
}

/** The take of `?take=` in the frame of `?frame=`, or the response refusing it; the name's pattern keeps both files in the frame's `takes` folder. */
function takePathsOf(env: ArtifactRoutesEnv, params: URLSearchParams): TakePaths | Response {
	const folder = frameFolderOf(env, params);
	if (folder instanceof Response) return folder;
	const take = params.get("take") ?? "";
	if (!STUDIO_TAKE_FILE.test(take)) return fail(400, "Expected ?take= naming a take file");
	return { take: join(folder, "takes", take), review: join(folder, "takes", nitpicksFile(take)) };
}

class Unreadable extends Error {}

/** A take's HTML and its review file, with when each last changed, in ms since the epoch. */
interface ReadReview {
	html: string;
	file: StudioNitpickFile;
	reviewedAt: number;
	takeChangedAt: number;
}

/** The take and its review; `null` while the agent has written no review. */
async function readReview(paths: TakePaths): Promise<ReadReview | null> {
	let text: string;
	let reviewedAt: number;
	try {
		[text, reviewedAt] = await Promise.all([readFile(paths.review, "utf8"), stat(paths.review).then(info => info.mtimeMs)]);
	} catch (err) {
		if (isMissing(err)) return null;
		throw err;
	}
	let file: unknown;
	try {
		file = JSON.parse(text);
	} catch {
		throw new Unreadable("The review file is not JSON");
	}
	if (!isStudioNitpickFile(file)) throw new Unreadable("The review file is not { nitpicks: [{ title, why, before, after }] }");
	const [html, takeChangedAt] = await Promise.all([readFile(paths.take, "utf8"), stat(paths.take).then(info => info.mtimeMs)]);
	return { html, file, reviewedAt, takeChangedAt };
}

const view = ({ html, file, reviewedAt, takeChangedAt }: ReadReview): StudioReview => ({
	reviewedAt,
	takeChangedAt,
	nitpicks: file.nitpicks.map((nitpick, id) => ({ ...nitpick, id, applies: nitpickApplies(nitpick, html) })),
});

/** Writes `text` to `path` whole: a reader, or the agent, never sees half a take. */
async function writeWhole(path: string, text: string): Promise<void> {
	const temporary = `${path}.${crypto.randomUUID().slice(0, 8)}.tmp`;
	await writeFile(temporary, text);
	await rename(temporary, path);
}

/** `file`'s nitpicks and the take `html` once `action` is done, in order, to each of `ids` it can be done to; the rest stay as they are. */
export function decide(html: string, file: StudioNitpickFile, { action, ids }: NitpickAction): { html: string; file: StudioNitpickFile } {
	const nitpicks = file.nitpicks.map(nitpick => ({ ...nitpick }));
	let take = html;
	for (const id of ids) {
		const nitpick = nitpicks[id];
		if (!nitpick) continue;
		if (action === "accept" && nitpick.decision !== "accepted") {
			const patched = replaceOnce(take, nitpick.before, nitpick.after);
			if (patched === null) continue;
			take = patched;
			nitpick.decision = "accepted";
		} else if (action === "undo" && nitpick.decision === "accepted") {
			const reverted = replaceOnce(take, nitpick.after, nitpick.before);
			if (reverted === null) continue;
			take = reverted;
			delete nitpick.decision;
		} else if (action === "dismiss" && nitpick.decision === undefined) {
			nitpick.decision = "dismissed";
		} else if (action === "restore" && nitpick.decision === "dismissed") {
			delete nitpick.decision;
		}
	}
	return { html: take, file: { nitpicks } };
}

/** The decisions in flight, by take path: each waits for the one before, so two clicks never patch the same take at once. */
const queues = new Map<string, Promise<unknown>>();

function inTurn<T>(key: string, run: () => Promise<T>): Promise<T> {
	const next = (queues.get(key) ?? Promise.resolve()).catch(() => {}).then(run);
	queues.set(key, next);
	void next.finally(() => queues.get(key) === next && queues.delete(key)).catch(() => {});
	return next;
}

const refuse = (err: unknown): Response | null => (err instanceof Unreadable ? fail(422, err.message) : isMissing(err) ? fail(404, "Not in the Studio") : null);

export function studioNitpickRoutes(kit: RouteKit, env: ArtifactRoutesEnv): Routes {
	return {
		"/api/studio/nitpicks": {
			GET: kit.get(params => {
				const paths = takePathsOf(env, params);
				if (paths instanceof Response) return paths;
				return answer(async () => {
					const review = await readReview(paths);
					return review && view(review);
				}, refuse);
			}),
			POST: kit.write(
				(body, params) => {
					const paths = takePathsOf(env, params);
					if (paths instanceof Response) return paths;
					return isNitpickAction(body) ? { paths, action: body } : fail(400, "Expected { action: accept | undo | dismiss | restore, ids }");
				},
				({ paths, action }) =>
					inTurn(paths.take, async (): Promise<StudioReview | Response> => {
						const review = await readReview(paths);
						if (!review) return fail(404, "The take has no review yet");
						const decided = decide(review.html, review.file, action);
						if (decided.html !== review.html) await writeWhole(paths.take, decided.html);
						await writeWhole(paths.review, `${JSON.stringify(decided.file, null, "\t")}\n`);
						const written = await readReview(paths);
						return view(written ?? { ...review, ...decided });
					}),
				refuse,
			),
		},
		"/api/studio/nitpick": {
			GET: kit.media(params => {
				const paths = takePathsOf(env, params);
				if (paths instanceof Response) return paths;
				const id = Number(params.get("nitpick"));
				const side = params.get("side");
				if (!Number.isInteger(id) || id < 0 || (side !== "before" && side !== "after")) return fail(400, "Expected ?nitpick=<id>&side=before|after");
				return answer(async () => {
					const review = await readReview(paths);
					const nitpick = review?.file.nitpicks[id];
					if (!review || !nitpick) return fail(404, "Not in the review");
					const sides = nitpickSides(nitpick, review.html);
					return sides ? takeResponse(sides[side]) : fail(409, "The take changed since the review: this nitpick no longer applies");
				}, refuse);
			}),
		},
	};
}
