import { IconCircleBanSign, IconCircleCheck, IconRecord, IconCircleX } from "central-icons";
import type { IconComponent } from "@/lib/icon-context";
import { useState } from "react";
import type { CheckRunState, PullRequestCheck } from "../../../../src/shared/github";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { type ChecksPresentation, presentChecks } from "../../../pull-request-checks";
import { durationWords } from "../../../routines-model";
import { type QuickActionsProps, QuickActionButtons } from "../../quick-actions";
import { Spinner } from "../../spinner";

const CHECK_RUN: Record<CheckRunState, { Icon: IconComponent; color: string; label: string }> = {
	failing: { Icon: IconCircleX, color: "text-destructive", label: "Failed" },
	pending: { Icon: Spinner, color: "text-warning-foreground", label: "Running" },
	passing: { Icon: IconCircleCheck, color: "text-success-foreground", label: "Passed" },
	skipped: { Icon: IconCircleBanSign, color: "text-muted-foreground/70", label: "Skipped" },
};

const CHECKS_STATE = {
	failing: CHECK_RUN.failing,
	pending: { Icon: IconRecord, color: "text-warning-foreground" },
	passing: CHECK_RUN.passing,
	none: { Icon: IconRecord, color: "text-muted-foreground" },
};

/** A check: its state's icon, its name, how long it took when `timed`, its state, and a link to its run; a failure says why under it. */
function CheckRow({ check: { name, state, url, reason, duration }, timed = false }: { check: PullRequestCheck; timed?: boolean }) {
	const { Icon, color, label } = CHECK_RUN[state];
	const why = state === "failing" ? reason : undefined;
	return (
		<li className="col-span-full grid grid-cols-subgrid items-center text-xs">
			<Icon aria-hidden className={cn("size-3.5 shrink-0", color)} />
			<Tooltip content={name}>
				<span className="min-w-0 truncate">{name}</span>
			</Tooltip>
			{timed && <span className="justify-self-end whitespace-nowrap tabular-nums text-muted-foreground">{duration !== undefined && durationWords(duration)}</span>}
			<span className="justify-self-end whitespace-nowrap text-muted-foreground">{label}</span>
			{url && <a href={url} target="_blank" rel="noreferrer" aria-label={`Details for ${name}`} className="text-primary hover:underline">Details</a>}
			{why && (
				<Tooltip content={why}>
					<p className="col-start-2 col-end-[-1] line-clamp-2 break-words text-muted-foreground">{why}</p>
				</Tooltip>
			)}
		</li>
	);
}

/** The checks that need attention and those running, then the completed ones, folded behind **Show all** while any of the first two remain. */
export function Checks({ summary }: { summary: ChecksPresentation }) {
	const [showAll, setShowAll] = useState(false);
	const { attention, running, completed } = summary;
	const canCollapse = attention.length + running.length > 0 && completed.length > 0;
	const visible = [...attention, ...running, ...(showAll || !canCollapse ? completed : [])];
	const hasDetails = visible.some(check => check.url !== null);
	return (
		<>
			<div className="-mr-3 max-h-64 overflow-y-auto">
				<ul className={cn("grid gap-x-2 gap-y-1 pr-3", hasDetails ? "grid-cols-[auto_minmax(0,1fr)_auto_auto]" : "grid-cols-[auto_minmax(0,1fr)_auto]")}>
					{visible.map((check, index) => <CheckRow key={`${index}:${check.name}`} check={check} />)}
				</ul>
			</div>
			{canCollapse && <Button variant="ghost" size="xs" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>{showAll ? "Show less" : "Show all"}</Button>}
		</>
	);
}

/** The CI tab: every check of the head commit, failing first, then running, then finished, with the quick actions that fix the failing ones. */
export function ChecksTab({ checks, quick }: { checks: PullRequestCheck[]; quick: QuickActionsProps }) {
	const { heading, text, attention, running, completed } = presentChecks(checks);
	const fixes = quick.actions.filter(action => action === "fix-ci" || action === "fix-ci-and-conflicts");
	if (checks.length === 0) return <p className="text-xs text-muted-foreground">No checks reported.</p>;
	return (
		<section aria-label="Checks" className="space-y-3">
			<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
				<div className="min-w-0">
					<h2 className="text-sm font-medium">{heading}</h2>
					<p className="text-xs text-muted-foreground">{text}</p>
				</div>
				<div className="ml-auto">
					<QuickActionButtons actions={fixes} pending={quick.pending} onRun={quick.onRun} />
				</div>
			</div>
			<ul className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] gap-x-3 gap-y-2">
				{[...attention, ...running, ...completed].map((check, index) => <CheckRow key={`${index}:${check.name}`} check={check} timed />)}
			</ul>
		</section>
	);
}

export function ChecksSummary({ checks }: { checks: PullRequestCheck[] }) {
	const summary = presentChecks(checks);
	const { Icon, color } = CHECKS_STATE[summary.state];
	return (
		<span className="ml-auto flex min-w-6 flex-1 items-center justify-end gap-x-1.5 text-xs text-muted-foreground">
			{summary.state === "none" ? <Icon aria-hidden className="size-3.5 shrink-0" /> : (
				<Popover>
					<PopoverTrigger
						render={
							<button type="button" aria-label={`Checks: ${summary.text}`} className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
								<Icon aria-hidden className={cn("size-3.5", color)} />
							</button>
						}
					/>
					<PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] space-y-2 p-3">
						<p className="text-sm font-medium">{summary.heading}</p>
						<p className="text-xs text-muted-foreground">{summary.text}</p>
						<Checks summary={summary} />
					</PopoverContent>
				</Popover>
			)}
			<span className="min-w-0 truncate tabular-nums @max-[30rem]/pr:sr-only">{summary.text}</span>
		</span>
	);
}
