/**
 * The paths of files in agent text, which open in the page's file dialog: `GET /api/file` reads the text files whose
 * extension `TEXT_FILE_EXTENSIONS` lists, and `GET /api/media` serves the images and videos `MEDIA_FILE_TYPES` lists.
 */
import { isVideoExtension, MEDIA_FILE_EXTENSIONS, TEXT_FILE_EXTENSIONS } from "../src/shared/transcript";
import { isAbsoluteDir, isWindowsPath } from "../src/shared/any-path";
import { machineMediaUrl } from "../src/shared/machines";

const EXTENSIONS = [...TEXT_FILE_EXTENSIONS, ...MEDIA_FILE_EXTENSIONS].join("|");
const SEGMENTS = String.raw`[\w.@+~-]+(?:\/[\w.@+~-]+)*\.(?:${EXTENSIONS})`;
/** A Windows path from its drive on; its folders may be parted either way. */
const DRIVE_PATH = String.raw`[a-z]:[\\/]${SEGMENTS.replaceAll(String.raw`\/`, String.raw`[\\/]`)}`;
const LINE = String.raw`(?::\d+(?:-\d+)?)?`;
/** A path in prose: absolute or `~/` only, since a relative one would match words such as `and/or.txt`. */
const PROSE_PATH = new RegExp(String.raw`(?<![\w~./:-])(?:(?:~\/|\/)${SEGMENTS}|${DRIVE_PATH})${LINE}(?![\w/])`, "gi");
/** An inline code span that is a path, relative ones included: `` `docs/usage.md:12` ``. */
const CODE_PATH = new RegExp(String.raw`^(?:(?:~\/|\.{0,2}\/)?${SEGMENTS}|${DRIVE_PATH})${LINE}$`, "i");
const LINKED_FILE = new RegExp(String.raw`\.(${EXTENSIONS})$`, "i");
const LINE_SUFFIX = /:\d+(?:-\d+)?$/;
/** Two letters at least: one is a Windows drive. */
const SCHEME = /^[a-z][a-z\d+.-]+:/i;

/** What a file in agent text is: a text file the dialog reads, or an image or video it shows. */
export type FileKind = "text" | "image" | "video";

/** The file a link's `href` names, without a `:line` suffix, or `null` for a web address or any other file. */
export function linkedFile(href: string): { path: string; kind: FileKind } | null {
	if (href === "" || SCHEME.test(href) || href.startsWith("#") || href.startsWith("?")) return null;
	const path = href.replace(LINE_SUFFIX, "");
	const extension = LINKED_FILE.exec(path)?.[1]?.toLowerCase();
	if (extension === undefined) return null;
	return { path, kind: TEXT_FILE_EXTENSIONS.includes(extension) ? "text" : isVideoExtension(extension) ? "video" : "image" };
}

/** Whether `path` is absolute or `~/`, as the transcript writes a path outside the session's directory. */
export function isAbsolutePath(path: string): boolean {
	return isAbsoluteDir(path) || path.startsWith("~/");
}

/**
 * The path the server reads for `path`: as it is when absolute or `~/`, else resolved against `base`, the session's
 * directory or the open file's, and still `~/` when `base` is; `null` without one.
 */
export function absoluteFilePath(path: string, base: string | null): string | null {
	if (isAbsolutePath(path)) return path;
	if (base === null) return null;
	const segments: string[] = [];
	const windows = isWindowsPath(base);
	for (const segment of `${base}/${path}`.split(windows ? /[\\/]/ : "/")) {
		if (segment === "..") segments.pop();
		else if (segment !== "" && segment !== ".") segments.push(segment);
	}
	if (windows) return `${base.startsWith("\\\\") ? "\\\\" : ""}${segments.join("\\")}`;
	return base.startsWith("~/") ? segments.join("/") : `/${segments.join("/")}`;
}

/** Where a relative path in a text starts: `dir`, and the session whose text it is, `null` for a file's text. `machine` is the id of the paired machine whose files the text names, absent for this computer's. */
export interface FileBase {
	dir: string;
	session: string | null;
	machine?: string;
}

/**
 * A file that a text names: `path`, absolute. A relative path in a session's text keeps its `session` and the path as
 * written, so that when `path` holds no file the server looks in the directories that session's commands ran in.
 * `machine` is its {@link FileBase}'s: only the images and videos of a paired machine load here.
 */
export interface FileTarget {
	path: string;
	lookup: { session: string; relative: string } | null;
	machine?: string;
}

/** The file that `path` in a text with `base` names, `null` when it is relative and the text has no base. */
export function fileTarget(path: string, base: FileBase | null): FileTarget | null {
	const absolute = absoluteFilePath(path, base?.dir ?? null);
	if (absolute === null) return null;
	const lookup = base?.session && !isAbsolutePath(path) ? { session: base.session, relative: path } : null;
	return { path: absolute, lookup, ...(base?.machine === undefined ? {} : { machine: base.machine }) };
}

/** The query `GET /api/file` and `GET /api/media` read for `target`. */
const fileQuery = ({ path, lookup }: FileTarget): URLSearchParams =>
	new URLSearchParams(lookup ? { path, session: lookup.session, relative: lookup.relative } : { path });

/** The `GET /api/file` address of the text file `target` names. */
export const textFileUrl = (target: FileTarget): string => `/api/file?${fileQuery(target)}`;

/** The `GET /api/media` address of the image or video `target` names, fetched through this computer when a paired machine holds it. */
export function mediaFileUrl(target: FileTarget): string {
	const url = `/api/media?${fileQuery(target)}`;
	return target.machine === undefined ? url : machineMediaUrl(target.machine, url);
}

interface MdNode {
	type: string;
	value?: string;
	url?: string;
	children?: MdNode[];
	data?: { hName: string; hProperties: Record<string, string> };
}

/** `text` with each prose path in it made a link. */
function linkProse(text: string): MdNode[] {
	const nodes: MdNode[] = [];
	let at = 0;
	for (const match of text.matchAll(PROSE_PATH)) {
		if (match.index > at) nodes.push({ type: "text", value: text.slice(at, match.index) });
		nodes.push({ type: "link", url: match[0], children: [{ type: "text", value: match[0] }] });
		at = match.index + match[0].length;
	}
	if (at < text.length) nodes.push({ type: "text", value: text.slice(at) });
	return nodes;
}

function linkPaths(parent: MdNode): void {
	if (!parent.children || parent.type === "link" || parent.type === "linkReference") return;
	parent.children = parent.children.flatMap(node => {
		if (node.type === "inlineCode" && CODE_PATH.test(node.value?.trim() ?? "")) return [{ type: "link", url: node.value!.trim(), children: [node] }];
		if (node.type === "text" && node.value) return linkProse(node.value);
		linkPaths(node);
		return [node];
	});
}

/**
 * A remark plugin that makes each file path in agent text a link, which `MessageMarkdown` opens in the file dialog, and
 * ends the text with a `figure` of the images and videos it names, in order and each once, but for those an image
 * already shows, so the message shows them as well as naming them.
 */
export const remarkFilePaths = () => (root: MdNode) => {
	linkPaths(root);
	const shown = new Set<string>();
	const named: string[] = [];
	const visit = (node: MdNode): void => {
		if (node.type === "image" && node.url) shown.add(node.url);
		if (node.type === "link" && node.url) {
			const file = linkedFile(node.url);
			if (file && file.kind !== "text") named.push(file.path);
		}
		node.children?.forEach(visit);
	};
	visit(root);
	const media = [...new Set(named)].filter(path => !shown.has(path));
	if (media.length > 0) root.children?.push({ type: "mediaStrip", children: [], data: { hName: "figure", hProperties: { dataMedia: JSON.stringify(media) } } });
};
