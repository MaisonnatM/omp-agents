/** The `file-header` rule: each source file opens with a block comment saying what it does. */
import type { Rule } from "../rule";

const HEADER = /^\/\*\*([\s\S]*?)\*\//;

export const fileHeader: Rule = {
	id: "file-header",
	why: "A file's top /** */ comment, before its imports, says what the file does; it replaces the per-file code-layout docs.",
	appliesTo: path => /^(src|web|desktop|scripts)\/.*\.tsx?$/.test(path) && !/\.(test|d)\.tsx?$/.test(path) && !path.includes("node_modules/") && !path.startsWith("web/components/ui/"),
	check(source) {
		const body = source.startsWith("#!") ? source.slice(source.indexOf("\n") + 1) : source;
		const header = HEADER.exec(body.trimStart());
		if (header && header[1].replace(/[\s*]/g, "") !== "") return [];
		return [{ line: 1, message: "the file does not open with a /** */ comment saying what it does" }];
	},
};
