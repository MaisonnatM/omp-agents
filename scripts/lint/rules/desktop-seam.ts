/** The `desktop-seam` rule: the desktop shell imports from `src/` only `src/shared/` and the Node-safe helpers listed here. */
import type { Rule } from "../rule";
import { importsUnder } from "./seam";

/** The modules outside `src/shared/` that run on Node without Bun or omp, so `bun build` can bundle them into the Electron main process. */
const NODE_SAFE = ["src/paths", "src/json", "src/fs", "src/server/auth", "src/server/address", "src/server/update-journal"];

export const desktopSeam: Rule = {
	id: "desktop-seam",
	why: "Electron's main process runs on Node, which cannot load the server's Bun calls or omp's modules; a helper joins NODE_SAFE only once it runs on Node.",
	// Tests run on Bun, never in the bundle.
	appliesTo: path => /^desktop\/.*\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path) && !path.includes("node_modules/"),
	check: (source, path) => importsUnder(source, path, ["src/", "web/"], ["src/shared/", ...NODE_SAFE]),
};
