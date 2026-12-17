/** `ThemeBackdrop`: the chosen dashboard theme's image or video behind the window. */
import { useReducedMotion } from "framer-motion";
import { mediaSrc } from "../api";
import { useAppliedTheme } from "../dashboard-theme";

/**
 * The chosen dashboard theme's backdrop around the page panel, under a wash of the theme's sidebar color so the sidebar's text stays
 * readable; a glass theme also shows it blurred behind the panel. An SVG draws as an image, so its own animation runs and its script
 * never does; a video plays muted on a loop, and stands on its first frame when the user turned motion off.
 */
export function ThemeBackdrop() {
	const backdrop = useAppliedTheme()?.backdrop;
	const reduceMotion = useReducedMotion() ?? false;
	if (!backdrop) return null;
	const src = mediaSrc(backdrop.src);
	const className = "pointer-events-none absolute inset-0 -z-10 size-full object-cover";
	return (
		<>
			{backdrop.video ? (
				<video key={src} className={className} src={src} autoPlay={!reduceMotion} preload="metadata" muted loop playsInline aria-hidden />
			) : (
				<img key={src} className={className} src={src} alt="" aria-hidden />
			)}
			<div className="pointer-events-none absolute inset-0 -z-10 bg-sidebar/40" aria-hidden />
			{/* The window header's small text sits on the backdrop, so its strip gets a stronger wash. */}
			<div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-(--window-header-height) bg-sidebar/70" aria-hidden />
		</>
	);
}
