/** What a session's **Studio** keeps on the server: each frame captured from the Browser, the **Takes** its agent wrote of it, and the take kept. */
import { isObject } from "../json";

/** A frame's CSS size, the page's at capture, which every take of it renders at. */
export interface StudioSize {
	width: number;
	height: number;
}

/** What the user decided about a frame's takes: the one kept, by file name, and the ones dropped. */
export interface StudioState {
	kept: string | null;
	dropped: string[];
}

/** One take: its file in the frame's `takes` folder, its number, which orders the takes, and the name its `<title>` gives. */
export interface StudioTake {
	file: string;
	number: number;
	name: string;
}

/** One frame: a capture of a page of the session's app, with its takes in order. */
export interface StudioFrame {
	id: string;
	/** The captured page's title, which the prompts name. */
	title: string;
	/** The name the user gave the frame, which the Studio shows in place of its title; absent until renamed. */
	name?: string;
	url: string;
	/** When it was captured, in ms since the epoch. */
	capturedAt: number;
	size: StudioSize;
	state: StudioState;
	takes: StudioTake[];
}

/** A session's Studio: the absolute folder its frames live in, which the prompts name to the agent, and its frames, newest first. */
export interface StudioList {
	dir: string;
	frames: StudioFrame[];
}

/** What a capture uploads: the page's PNG in base64, its address, title, and CSS size. */
export interface StudioCapture {
	png: string;
	url: string;
	title: string;
	size: StudioSize;
}

export const EMPTY_STUDIO_STATE: StudioState = { kept: null, dropped: [] };

/** A frame's folder name, which the server makes: no dot or slash, so it never leaves the Studio's folder. */
export const STUDIO_FRAME_ID = /^[a-z0-9-]{1,64}$/;

/** A take's file name, `<n>-<slug>.html`: no slash, so it never leaves the frame's `takes` folder. */
export const STUDIO_TAKE_FILE = /^(\d{1,4})-[a-z0-9-]{0,80}\.html$/;

/** The number a take's file name starts with, or `null` for a file that is no take. */
export function takeNumber(file: string): number | null {
	const match = STUDIO_TAKE_FILE.exec(file);
	return match ? Number(match[1]) : null;
}

/** Takes in the order the filmstrip shows them: by number, then by file name. */
export const byTakeNumber = (a: StudioTake, b: StudioTake): number => a.number - b.number || a.file.localeCompare(b.file);

const isSize = (value: unknown): value is StudioSize =>
	isObject(value) && [value.width, value.height].every(side => typeof side === "number" && Number.isFinite(side) && side > 0 && side <= 20_000);

export function isStudioState(value: unknown): value is StudioState {
	if (!isObject(value)) return false;
	const { kept, dropped } = value;
	return (kept === null || (typeof kept === "string" && STUDIO_TAKE_FILE.test(kept))) && Array.isArray(dropped) && dropped.every(file => typeof file === "string" && STUDIO_TAKE_FILE.test(file));
}

export const isStudioCapture = (value: unknown): value is StudioCapture =>
	isObject(value) && typeof value.png === "string" && typeof value.url === "string" && typeof value.title === "string" && isSize(value.size);

/** The frame's saved facts, `frame.json`, without what its folder holds. */
export type StudioFrameFacts = Pick<StudioFrame, "title" | "name" | "url" | "capturedAt" | "size">;

export const isStudioFrameFacts = (value: unknown): value is StudioFrameFacts =>
	isObject(value) &&
	typeof value.title === "string" &&
	(value.name === undefined || typeof value.name === "string") &&
	typeof value.url === "string" &&
	typeof value.capturedAt === "number" &&
	isSize(value.size);

/** The longest name a frame takes. */
export const STUDIO_FRAME_NAME_MAX = 200;

/** A rename's body: the frame's new name, not blank and at most {@link STUDIO_FRAME_NAME_MAX} characters once trimmed. */
export const isStudioRename = (value: unknown): value is { name: string } =>
	isObject(value) && typeof value.name === "string" && value.name.trim().length > 0 && value.name.trim().length <= STUDIO_FRAME_NAME_MAX;
