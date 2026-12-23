/** The runtime patches this checkout keeps for omp, which `scripts/omp-patch.ts` applies. */
import { readdirSync } from "node:fs";
import { join } from "node:path";

export const PATCHES_DIR = join(import.meta.dir, "..", "..", "patches");

/** The patch files for omp `version`, in the order they apply; empty when none was ported to it. */
export const patchesFor = (version: string): string[] =>
	readdirSync(PATCHES_DIR)
		.filter(file => file.startsWith(`omp-${version}-`) && file.endsWith(".patch"))
		.sort();
