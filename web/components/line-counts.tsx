import { IconCircleInfo } from "central-icons";
import type { Lines } from "../../src/shared/file-tiers";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** `+12 −3`, the lines added and removed; a zero or unknown (`null`) part is left out, and nothing renders when both are. */
export function LineCounts({ added, removed, className }: { added: number | null; removed: number | null; className?: string }) {
	if (!added && !removed) return null;
	return (
		<span className={cn("shrink-0 font-mono text-[11px] whitespace-nowrap tabular-nums", className)}>
			{!!added && (
				<span className="text-emerald-700 dark:text-emerald-400">
					+{added.toLocaleString()}
					<span className="sr-only"> added</span>
				</span>
			)}
			{!!added && !!removed && " "}
			{!!removed && (
				<span className="text-red-700 dark:text-red-400">
					−{removed.toLocaleString()}
					<span className="sr-only"> removed</span>
				</span>
			)}
		</span>
	);
}

/**
 * The lines source files add and remove, with an info button whose tooltip and name give every file's lines. Every
 * file's lines alone when `source` is `null`, as while they are unknown, or when the source files hold all of them.
 * `className` sizes the counts.
 */
export function SourceLineCounts({ source, all, className }: { source: Lines | null; all: Lines; className?: string }) {
	if (!source || (source.added === all.added && source.removed === all.removed)) return <LineCounts added={all.added} removed={all.removed} className={className} />;
	const sentence = `Source files only, leaving out tests, lockfiles and generated files. Every file: +${all.added.toLocaleString()} −${all.removed.toLocaleString()}`;
	return (
		<span className="inline-flex shrink-0 items-center">
			<LineCounts added={source.added} removed={source.removed} className={className} />
			<Tooltip content={sentence}>
				<Button size="icon-xs" variant="ghost-muted" aria-label={sentence} className="-my-1">
					<IconCircleInfo aria-hidden />
				</Button>
			</Tooltip>
		</span>
	);
}
