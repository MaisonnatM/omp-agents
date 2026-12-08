/**
 * The **Studio**'s rules, apart from React: the filmstrip of a frame, keep and drop, the takes a request still waits
 * for, and the prompts that ask the session for **Takes** and to build the one kept.
 */
import type { StudioFrame, StudioState, StudioTake, TakeElement } from "../src/shared/studio";

/** The filmstrip's first item, the capture itself; every other item is a take's file name. */
export const ORIGINAL = "original";

/** How many takes **Five takes** asks for. */
export const FIVE_TAKES = 5;

/** How long the Studio waits for a requested take before it stops showing it as generating: 20 minutes. */
export const PENDING_MS = 20 * 60 * 1000;

/** The takes the filmstrip shows, in order: every one not dropped. */
export const shownTakes = (frame: StudioFrame): StudioTake[] => frame.takes.filter(take => !frame.state.dropped.includes(take.file));

/** The filmstrip's items: {@link ORIGINAL}, then each shown take's file. */
export const filmstrip = (frame: StudioFrame): string[] => [ORIGINAL, ...shownTakes(frame).map(take => take.file)];

/** The item `delta` steps from `selected` in `items`, stopping at either end; from an item no longer there, the first. */
export function step(items: readonly string[], selected: string, delta: number): string {
	const at = items.indexOf(selected);
	if (at === -1) return items[0] ?? ORIGINAL;
	return items[Math.min(items.length - 1, Math.max(0, at + delta))]!;
}

/** `state` with `item` kept; keeping the original keeps no take. */
export const keep = (state: StudioState, item: string): StudioState => ({ ...state, kept: item === ORIGINAL ? null : item });

/** `state` with take `file` dropped, and no longer kept. */
export const drop = (state: StudioState, file: string): StudioState => ({
	kept: state.kept === file ? null : state.kept,
	dropped: state.dropped.includes(file) ? state.dropped : [...state.dropped, file],
});

/** What the filmstrip selects once `file` leaves `items`: the next item, else the one before. */
export function selectionAfterDrop(items: readonly string[], file: string): string {
	const at = items.indexOf(file);
	return items[at + 1] ?? items[at - 1] ?? ORIGINAL;
}

/** The number the next take of `frame` gets: one past the highest, so a dropped take's number is never reused. */
export const nextTakeNumber = (frame: StudioFrame): number => Math.max(0, ...frame.takes.map(take => take.number)) + 1;

/** The name an item shows: "Original", else its take's. */
export const itemName = (frame: StudioFrame, item: string): string => (item === ORIGINAL ? "Original" : (frame.takes.find(take => take.file === item)?.name ?? item));

/** The name a frame shows: the one the user gave it, else its page's title. */
export const frameName = (frame: StudioFrame): string => frame.name ?? frame.title;

/** The name a rename to `draft` saves: `draft` trimmed, or `null` when that is blank or the name the frame already shows. */
export function renamedTo(frame: StudioFrame, draft: string): string | null {
	const name = draft.trim();
	return name && name !== frameName(frame) ? name : null;
}

/** The frame the Studio shows once frame `id` leaves `ids`: the next one, else the one before, else none. */
export function frameAfterDelete(ids: readonly string[], id: string): string | null {
	const at = ids.indexOf(id);
	return at === -1 ? null : (ids[at + 1] ?? ids[at - 1] ?? null);
}

/** Takes a frame waits for: until it holds `target` take files, or `expires`, in ms since the epoch. */
export interface Pending {
	frameId: string;
	target: number;
	expires: number;
}

/** `pending` once `count` more takes of `frame` are asked for, on top of what it already waits for. */
export function addPending(pending: readonly Pending[], frame: StudioFrame, count: number, now: number): Pending[] {
	const waited = pending.find(each => each.frameId === frame.id && each.expires > now);
	const target = Math.max(waited?.target ?? 0, frame.takes.length) + count;
	return [...pending.filter(each => each.frameId !== frame.id), { frameId: frame.id, target, expires: now + PENDING_MS }];
}

/** How many takes each frame still waits for at `now`, by frame id; a frame waiting for none is absent. */
export function waiting(pending: readonly Pending[], frames: readonly StudioFrame[], now: number): Map<string, number> {
	const counts = new Map<string, number>();
	for (const { frameId, target, expires } of pending) {
		const frame = frames.find(each => each.id === frameId);
		const missing = frame ? target - frame.takes.length : 0;
		if (missing > 0 && expires > now) counts.set(frameId, missing);
	}
	return counts;
}

/** The files the prompts name, under the Studio's folder `dir`. */
export function framePaths(dir: string, frame: StudioFrame): { capture: string; takes: string } {
	const folder = `${dir}/${frame.id}`;
	return { capture: `${folder}/capture.png`, takes: `${folder}/takes` };
}

/** What every take file must be, which each prompt that asks for one repeats to the subagents. */
function takeRules(frame: StudioFrame): string[] {
	return [
		`- One self-contained HTML file that renders the whole page at ${frame.size.width}×${frame.size.height} CSS pixels.`,
		"- Its first `<title>` names the take's direction in two or three words, such as `Clean table` or `Dense ops`, never the page's own title.",
		"- Keep the page's content: the same data, text, and actions. Change the design, not what the page says.",
		"- Inline CSS and JS; the UI SDK from jsdelivr (`@ui-sdk/web`) is the only external code allowed. No external images: draw with CSS, inline SVG, or data: URLs.",
		"- Write the file once, complete; the Studio shows it as soon as it exists.",
		"- Do not change the app's code.",
	];
}

/** The base a request starts from: the capture, or a take's file, as the prompt names it. */
function baseOf(dir: string, frame: StudioFrame, item: string): string {
	const paths = framePaths(dir, frame);
	return item === ORIGINAL ? `the capture \`${paths.capture}\`` : `the take "${itemName(frame, item)}" in \`${paths.takes}/${item}\``;
}

/** The page a prompt is about. */
const pageLine = (dir: string, frame: StudioFrame): string =>
	`the page "${frame.title}" at ${frame.url}, captured at ${frame.size.width}×${frame.size.height} in \`${framePaths(dir, frame).capture}\``;

/** The take files a prompt names: `count` of them from the frame's next number, each with a slug for its subagent to fill in. */
function takeFiles(dir: string, frame: StudioFrame, count: number): string[] {
	const first = nextTakeNumber(frame);
	return Array.from({ length: count }, (_, index) => `\`${framePaths(dir, frame).takes}/${first + index}-<slug>.html\``);
}

/** **Five takes**: five subagents, each a different direction for the frame's page. */
export function fiveTakesPrompt(dir: string, frame: StudioFrame): string {
	return [
		`Studio: make ${FIVE_TAKES} design takes of ${pageLine(dir, frame)}.`,
		"",
		`Spawn ${FIVE_TAKES} subagents at once, one per take, each with its own direction, such as a calmer table, cards, a dense layout, a split view, or a bolder brand, so the takes differ in layout and hierarchy, not only in color. Give each the capture to look at. Each writes one file, with a slug of lowercase words and hyphens naming its direction:`,
		...takeFiles(dir, frame, FIVE_TAKES).map(file => `- ${file}`),
		"",
		"Each file:",
		...takeRules(frame),
		"",
		"Reply with one line per take once every file exists.",
	].join("\n");
}

/** **Duplicate and improve**: one subagent that writes a better version of `item`. */
export function improvePrompt(dir: string, frame: StudioFrame, item: string): string {
	return [
		`Studio: make one new take of ${pageLine(dir, frame)}, improving on ${baseOf(dir, frame, item)}.`,
		"",
		`Spawn one subagent for it. It keeps the direction of what it starts from and makes it better: clearer hierarchy, steadier spacing and alignment, better contrast, nothing generic. It writes ${takeFiles(dir, frame, 1)[0]}, with a slug of lowercase words and hyphens naming the take, and leaves the file it starts from as it is.`,
		"",
		"The file:",
		...takeRules(frame),
		"",
		"Reply with one line once the file exists.",
	].join("\n");
}

/** How a prompt names an element pointed at in a take: its tag, its text, and the selector that finds it in the take's file. */
function elementLine(element: TakeElement): string {
	const text = element.text ? `with the text "${element.text}"` : "with no text";
	return `the \`<${element.tag}>\` ${text}, which \`document.querySelector(${JSON.stringify(element.selector)})\` finds in that file`;
}

/** The prompt box: one subagent that makes the change `ask` to `item`, or with `element` only to that element of it, as a new take. */
export function changePrompt(dir: string, frame: StudioFrame, item: string, ask: string, element: TakeElement | null = null): string {
	return [
		`Studio: change ${element ? "one element of " : ""}${baseOf(dir, frame, item)}, a take of ${pageLine(dir, frame)}.`,
		...(element ? ["", `The element: ${elementLine(element)}.`] : []),
		"",
		"The change:",
		ask.trim(),
		"",
		`Spawn one subagent for it. It starts from a copy of that file, ${element ? "changes that element as asked and leaves every other element as it is" : "makes the change and nothing else"}, and writes the result as a new take ${takeFiles(dir, frame, 1)[0]}, with a slug of lowercase words and hyphens naming it, leaving the file it starts from as it is.`,
		"",
		"The file:",
		...takeRules(frame),
		"",
		"Reply with one line once the file exists.",
	].join("\n");
}

/** **Send to session**: build take `take` of `frame` in the app. */
export function implementPrompt(dir: string, frame: StudioFrame, take: StudioTake): string {
	const paths = framePaths(dir, frame);
	return [
		`Studio: change the app so the page at ${frame.url} looks like the take "${take.name}" in \`${paths.takes}/${take.file}\`, an HTML mock at ${frame.size.width}×${frame.size.height}.`,
		`The page as it looks now is in \`${paths.capture}\`.`,
		"",
		"Build it with the app's own components, tokens, and data: the take is a picture of the goal, not code to copy. Keep every action the page has now. Then screenshot the page at the same size and compare it with the take.",
	].join("\n");
}
