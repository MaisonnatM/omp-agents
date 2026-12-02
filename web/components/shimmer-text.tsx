import { cn } from "@/lib/utils";

/**
 * Text with a light band sweeping across it, right to left, for work in progress: the caller's color, lit at the band's middle with the foreground.
 * A foreground copy lies over the text in a masked window; the window slides across while the copy slides back as far, so only transforms move and the compositor runs the sweep without repainting.
 * With reduced motion it is plain text, and inside a `data-offscreen` element the sweep pauses.
 */
export function ShimmerText({ children, className }: { children: string; className?: string }) {
	return (
		<span className={cn("shimmer-text", className)}>
			{children}
			<span aria-hidden="true" className="shimmer-text-band">
				<span className="shimmer-text-copy">{children}</span>
			</span>
		</span>
	);
}
