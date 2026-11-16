import { useReducedMotion } from "framer-motion";
import { mediaSrc } from "../api";
import { isVideoExtension, mediaUrl } from "../../src/shared/transcript";
import { backdropExtension } from "../../src/shared/themes";
import { useAppliedTheme } from "../theme";

/**
 * The chosen dashboard theme's backdrop around the page panel, under a wash of the theme's sidebar color so the sidebar's text stays
 * readable; a glass theme also shows it blurred behind the panel. An SVG draws as an image, so its own animation runs and its script
 * never does; a video plays muted on a loop, and stands on its first frame when the user turned motion off.
 */
export function ThemeBackdrop() {
	const theme = useAppliedTheme();
	const reduceMotion = useReducedMotion() ?? false;
	if (!theme?.backdrop) return null;
	const src = mediaSrc(`${mediaUrl(theme.backdrop)}&v=${theme.version}`);
	const className = "pointer-events-none absolute inset-0 -z-10 size-full object-cover";
	return (
		<>
			{isVideoExtension(backdropExtension(theme.backdrop) ?? "") ? (
				<video key={src} className={className} src={src} autoPlay={!reduceMotion} preload="metadata" muted loop playsInline aria-hidden />
			) : (
				<img key={src} className={className} src={src} alt="" aria-hidden />
			)}
			<div className="pointer-events-none absolute inset-0 -z-10 bg-sidebar/40" aria-hidden />
		</>
	);
}
