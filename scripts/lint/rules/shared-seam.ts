/** The `shared-seam` rule: src/shared/ imports nothing from the server, the page, or the desktop shell. */
import type { Rule } from "../rule";
import { importsUnder } from "./seam";

export const sharedSeam: Rule = {
	id: "shared-seam",
	why: "src/shared/ holds the contracts the server, the page, and the desktop shell all read, so it imports none of src/server/, web/, or desktop/.",
	appliesTo: path => /^src\/shared\/.*\.tsx?$/.test(path),
	check: (source, path) => importsUnder(source, path, ["src/server/", "web/", "desktop/"]),
};
