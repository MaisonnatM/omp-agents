import { mediaSrc } from "../api";
import { isVideoExtension } from "../../src/shared/transcript";
import { backdropExtension } from "../../src/shared/themes";
import { useAppliedTheme } from "../theme";

/**
 * The chosen dashboard theme's backdrop, behind the window's sidebar and tabs, and behind the panels when the theme is glass.
 * An SVG draws as an image, so its own animation runs and its script never does; a video plays muted on a loop.
 */
export function ThemeBackdrop() {
	const theme = useAppliedTheme();
	if (!theme?.backdrop) return null;
	const src = mediaSrc(`/api/media?path=${encodeURIComponent(theme.backdrop)}&v=${theme.version}`);
	const className = "pointer-events-none absolute inset-0 -z-10 size-full object-cover";
	return isVideoExtension(backdropExtension(theme.backdrop) ?? "") ? (
		<video key={src} className={className} src={src} autoPlay muted loop playsInline aria-hidden />
	) : (
		<img key={src} className={className} src={src} alt="" aria-hidden />
	);
}
