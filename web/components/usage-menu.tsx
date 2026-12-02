import { IconChip } from "central-icons";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { DashboardState } from "../dashboard-state";
import { TONE_CLASS } from "./gauge-tile";
import { MemoryCard } from "./memory-card";
import { accountTags, NO_PLANS, PlanNote, PlanTiles, planGauge } from "./plan-usage";

/** The note on plan usage, one bar row per plan account, then this Mac's memory. */
export function UsageList({ usage }: { usage: DashboardState["usage"] }) {
	const plans = usage?.error === null ? usage.plans : NO_PLANS;
	return (
		<div className="flex flex-col gap-2 text-xs">
			<PlanNote usage={usage} />
			{plans.length > 0 && (
				<ul aria-label="Plan usage" className="flex flex-col gap-0.5">
					<PlanTiles plans={plans} />
				</ul>
			)}
			<ul aria-label="Memory" className="flex flex-col gap-0.5">
				<MemoryCard />
			</ul>
		</div>
	);
}

/** The window header's usage button: the tightest plan's share left, which opens the usage list. */
export function UsageMenu({ usage }: { usage: DashboardState["usage"] }) {
	const plans = usage?.error === null ? usage.plans : NO_PLANS;
	const tags = accountTags(plans);
	const tightest = plans
		.map(plan => planGauge(plan, tags.get(plan)))
		.filter(gauge => gauge.left !== null)
		.reduce<ReturnType<typeof planGauge> | null>((low, gauge) => (low === null || (gauge.left ?? 1) < (low.left ?? 1) ? gauge : low), null);
	return (
		<Popover>
			<PopoverTrigger
				render={
					<Button variant="ghost" size="compact" className="gap-1.5 text-xs tabular-nums text-muted-foreground" aria-label={tightest ? `Usage: ${tightest.label}` : "Usage"}>
						<IconChip className="size-3.5" />
						{tightest && <span className={cn("font-medium", TONE_CLASS[tightest.tone].text)}>{tightest.value}</span>}
					</Button>
				}
			/>
			<PopoverContent align="end" className="w-80 p-2">
				<UsageList usage={usage} />
			</PopoverContent>
		</Popover>
	);
}
