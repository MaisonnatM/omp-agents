/** Change rules for files that must change together: when one of a set changes, the files that record or render it change too. */
import type { ChangeRule } from "../rule";

const PATCHES = "web/components/ui/PATCHES.md";
const ICON_SVG = "desktop/icon.svg";
const ICON_PNG = "desktop/icon.png";

/** A rule that, once any changed path matches `trigger`, flags each of `required` the change left alone. */
function changedTogether(id: string, why: string, trigger: (path: string) => boolean, required: string[]): ChangeRule {
	return {
		id,
		why,
		check(changed) {
			const triggers = [...changed].filter(trigger).sort();
			if (triggers.length === 0) return [];
			return required.filter(file => !changed.has(file)).map(file => ({ file, message: `update it too: ${triggers.join(", ")} changed` }));
		},
	};
}

export const vendoredUiPatches = changedTogether(
	"vendored-ui-patches",
	`A change to a vendored file in web/components/ui/ adds or updates its entry in ${PATCHES}, so a registry upgrade can merge it.`,
	path => path.startsWith("web/components/ui/") && path !== PATCHES,
	[PATCHES],
);

export const desktopIconPair = changedTogether(
	"desktop-icon-pair",
	`${ICON_PNG} is ${ICON_SVG} rendered at 1024 px, since Electron reads no SVG; change the SVG and render it again to the PNG in the same change.`,
	path => path === ICON_SVG || path === ICON_PNG,
	[ICON_SVG, ICON_PNG],
);
