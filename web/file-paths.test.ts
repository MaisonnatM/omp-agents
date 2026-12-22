import { expect, test } from "bun:test";
import { machineMediaUrl } from "../src/shared/machines";
import { absoluteFilePath, fileTarget, linkedFile, mediaFileUrl, remarkFilePaths, textFileUrl } from "./file-paths";

test("an image a paired machine's session names loads from that machine, by an absolute or a relative path", () => {
	const base = { dir: "C:\\code\\game", session: "s1", machine: "pc" };
	const src = (path: string) => mediaFileUrl(fileTarget(path, base)!);
	expect(src("C:/code/game/shots/a.jpg")).toBe(machineMediaUrl("pc", "/api/media?path=C%3A%2Fcode%2Fgame%2Fshots%2Fa.jpg"));
	expect(src("shots/a.jpg")).toBe(machineMediaUrl("pc", "/api/media?path=C%3A%5Ccode%5Cgame%5Cshots%5Ca.jpg&session=s1&relative=shots%2Fa.jpg"));
});

test("a relative path in a session's text keeps its session for the server's lookup; an absolute one, or a file's text, does not", () => {
	const session = { dir: "/code/app", session: "s1" };
	expect(fileTarget("zen/a.md", session)).toEqual({ path: "/code/app/zen/a.md", lookup: { session: "s1", relative: "zen/a.md" } });
	expect(fileTarget("~/notes/a.md", session)).toEqual({ path: "~/notes/a.md", lookup: null });
	expect(fileTarget("zen/a.md", { dir: "/notes", session: null })).toEqual({ path: "/notes/zen/a.md", lookup: null });
	expect(fileTarget("zen/a.md", null)).toBeNull();
	expect(textFileUrl({ path: "/code/app/zen/a.md", lookup: { session: "s1", relative: "zen/a.md" } })).toBe("/api/file?path=%2Fcode%2Fapp%2Fzen%2Fa.md&session=s1&relative=zen%2Fa.md");
});

test("a relative path resolves against its base, dot segments included", () => {
	expect(absoluteFilePath("../notes/plan.md", "/repo/docs")).toBe("/repo/notes/plan.md");
	expect(absoluteFilePath("./usage.md", "/repo/docs/")).toBe("/repo/docs/usage.md");
	expect(absoluteFilePath("~/plan.md", null)).toBe("~/plan.md");
	expect(absoluteFilePath("../docs/plan.md", "~/.omp/agent/skills")).toBe("~/.omp/agent/docs/plan.md");
	expect(absoluteFilePath("plan.md", null)).toBeNull();
});

test("a link names a file only without a scheme, and loses its line suffix", () => {
	expect(linkedFile("/tmp/report.TSV:12-30")).toEqual({ path: "/tmp/report.TSV", kind: "text" });
	expect(linkedFile("https://example.com/readme.md")).toBeNull();
	expect(linkedFile("#readme.md")).toBeNull();
	expect(linkedFile("/tmp/report.pdf")).toBeNull();
});

test("an image or video path is named by its kind, whatever its case", () => {
	expect(linkedFile("tmp/shot.PNG")).toEqual({ path: "tmp/shot.PNG", kind: "image" });
	expect(linkedFile("~/demo.mov")).toEqual({ path: "~/demo.mov", kind: "video" });
	expect(linkedFile("https://example.com/shot.png")).toBeNull();
});

test("a Windows path in prose or code links, a relative one resolves in its directory, and a web address stays one", () => {
	const root = { type: "root", children: [{ type: "paragraph", children: [{ type: "text", value: "See C:\\code\\my-app\\notes.md:12, not http://x.y/a.md." }, { type: "inlineCode", value: "C:/code/b.md" }] }] };
	remarkFilePaths()(root);
	expect(root.children[0]!.children.flatMap(node => ("url" in node ? [node.url] : []))).toEqual(["C:\\code\\my-app\\notes.md:12", "C:/code/b.md"]);
	expect(linkedFile("C:\\code\\notes.md:3")).toEqual({ path: "C:\\code\\notes.md", kind: "text" });
	expect(absoluteFilePath("../docs/x.md", "C:\\code\\app")).toBe("C:\\code\\docs\\x.md");
});
