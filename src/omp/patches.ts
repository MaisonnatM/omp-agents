/** The runtime patches this checkout keeps for omp, which `scripts/omp-patch.ts` applies. */
import { readdirSync } from "node:fs";
import { join } from "node:path";

export const PATCHES_DIR = join(import.meta.dir, "..", "..", "patches");

/** What stops working without each patch, by its name in `patches/`, in the words the update notice shows; `null` for one a user would not notice. */
export const PATCH_LOSSES: Record<string, string | null> = {
	"credit-balance-fallback": "the switch to another login or model when credits run out",
	"lazy-mcp": null,
	"paid-cursor-fallback": "the paid fallback model",
	"rpc-sees-new-models": "new models in running sessions",
	"runtime-tool-contracts": null,
	"slim-get-state": null,
	"usage-health-sees-new-logins": "new logins in running sessions",
};

/** The patch files for omp `version`, in the order they apply; empty when none was ported to it. */
export const patchesFor = (version: string): string[] =>
	readdirSync(PATCHES_DIR)
		.filter(file => file.startsWith(`omp-${version}-`) && file.endsWith(".patch"))
		.sort();

/** What an update from omp `current` to `latest` stops until patches are ported to `latest`; empty once any are, since a port drops a patch only when omp no longer needs it. */
export function lossesOfUpdate(current: string, latest: string, patches = patchesFor): string[] {
	if (patches(latest).length > 0) return [];
	return patches(current).flatMap(file => PATCH_LOSSES[file.slice(`omp-${current}-`.length, -".patch".length)] ?? []);
}
