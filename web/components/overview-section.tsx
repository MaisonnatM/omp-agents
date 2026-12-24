/** `OverviewSection`, the folding section each part of the right sidebar's **Overview** tab sits in. */
import { IconChevronDownSmall } from "central-icons";
import type { ReactNode } from "react";
import type { ControlId } from "../../src/shared/activity";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";

interface OverviewSectionProps {
	title: string;
	/** How many items the section lists, after its title. */
	count: number;
	/** Shown at the header's end in small type, such as the files' added and removed lines; it may hold buttons, so it sits beside the folding header rather than in it, which still takes the clicks and hover of its text. */
	detail?: ReactNode;
	open: boolean;
	onToggle: () => void;
	/** The Activity control a click on the folding header records. */
	fold: ControlId;
	children: ReactNode;
}

/** A filled folding header, its title then its count, over the section's body, which scrolls on its own past a maximum height so a long list leaves the next sections in reach. The whole row folds and lights on hover, except the buttons in `detail`. */
export function OverviewSection({ title, count, detail, open, onToggle, fold, children }: OverviewSectionProps) {
	return (
		<Collapsible open={open} onOpenChange={onToggle}>
			<div className="relative isolate flex h-7 items-center rounded-lg bg-muted">
				<h3 className="flex h-full min-w-0 flex-1">
					<CollapsibleTrigger
						{...activityControl(fold)}
						className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-lg px-3 text-left text-[13px] font-medium text-foreground outline-none after:absolute after:inset-0 after:-z-10 after:rounded-lg hover:after:bg-hover focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
					>
						<span className="truncate">{title}</span>
						<span className="shrink-0 font-normal text-muted-foreground tabular-nums">{count}</span>
						<IconChevronDownSmall aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", !open && "-rotate-90")} />
					</CollapsibleTrigger>
				</h3>
				{detail && <div className="pointer-events-none flex shrink-0 items-center gap-0.5 pr-1.5 text-[11px] tabular-nums [&_button]:pointer-events-auto">{detail}</div>}
			</div>
			<CollapsibleContent keepMounted className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 ease-out data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">
				<div className="scroll-fade max-h-80 scroll-py-6 overflow-y-auto">{children}</div>
			</CollapsibleContent>
		</Collapsible>
	);
}
