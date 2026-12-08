/**
 * A **Take**'s **Nitpicks** as the Studio keeps them: the session's agent writes `<n>-<slug>.nitpicks.json` beside the
 * take file, one before/after HTML patch per nitpick, and the user accepts, dismisses, or undoes each one.
 */
import { isObject } from "../json";

/** What the user decided about one nitpick; a nitpick with none is open. */
export type NitpickDecision = "accepted" | "dismissed";

/** One nitpick as `nitpicks.json` holds it: a short title, why it matters, and the HTML it replaces in the take with what. */
export interface StudioNitpick {
	title: string;
	why: string;
	before: string;
	after: string;
	decision?: NitpickDecision;
}

/** What the agent writes beside a take, and the server rewrites with each decision. */
export interface StudioNitpickFile {
	nitpicks: StudioNitpick[];
}

/**
 * One nitpick as the Studio lists it: its place in the file, and whether its patch applies to the take as it is now,
 * `before` once in it for an open one, `after` once in it for an accepted one.
 */
export interface StudioNitpickView extends StudioNitpick {
	id: number;
	applies: boolean;
}

/** A take's review: when its file was written, when the take last changed, both in ms since the epoch, and its nitpicks. */
export interface StudioReview {
	reviewedAt: number;
	takeChangedAt: number;
	nitpicks: StudioNitpickView[];
}

/** What a decision route takes: what to do to the nitpicks `ids`, applied in order. */
export interface NitpickAction {
	action: "accept" | "undo" | "dismiss" | "restore";
	ids: number[];
}

/** The review file beside take `take`: `3-cards.html` has `3-cards.nitpicks.json`. */
export const nitpicksFile = (take: string): string => take.replace(/\.html$/, ".nitpicks.json");

/** `html` with its one `from` replaced by `to`, or `null` when `from` is absent or there more than once, so a patch never lands at a guess. */
export function replaceOnce(html: string, from: string, to: string): string | null {
	const at = html.indexOf(from);
	if (at < 0 || html.indexOf(from, at + 1) >= 0) return null;
	return html.slice(0, at) + to + html.slice(at + from.length);
}

/** Whether nitpick `nitpick`'s patch applies to `html`: forward while it is open or dismissed, backward once accepted. */
export const nitpickApplies = (nitpick: StudioNitpick, html: string): boolean =>
	nitpick.decision === "accepted" ? replaceOnce(html, nitpick.after, nitpick.before) !== null : replaceOnce(html, nitpick.before, nitpick.after) !== null;

/** The take without and with `nitpick`, from the take `html` as it is now, or `null` when its patch no longer applies. */
export function nitpickSides(nitpick: StudioNitpick, html: string): { before: string; after: string } | null {
	if (nitpick.decision === "accepted") {
		const before = replaceOnce(html, nitpick.after, nitpick.before);
		return before === null ? null : { before, after: html };
	}
	const after = replaceOnce(html, nitpick.before, nitpick.after);
	return after === null ? null : { before: html, after };
}

const isNitpick = (value: unknown): value is StudioNitpick =>
	isObject(value) &&
	typeof value.title === "string" &&
	typeof value.why === "string" &&
	typeof value.before === "string" &&
	value.before !== "" &&
	typeof value.after === "string" &&
	(value.decision === undefined || value.decision === "accepted" || value.decision === "dismissed");

export const isStudioNitpickFile = (value: unknown): value is StudioNitpickFile => isObject(value) && Array.isArray(value.nitpicks) && value.nitpicks.every(isNitpick);

const ACTIONS: readonly string[] = ["accept", "undo", "dismiss", "restore"];

export const isNitpickAction = (value: unknown): value is NitpickAction =>
	isObject(value) && typeof value.action === "string" && ACTIONS.includes(value.action) && Array.isArray(value.ids) && value.ids.every(id => Number.isInteger(id) && id >= 0);
