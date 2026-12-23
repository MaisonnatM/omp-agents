/** The sidebar's foot: how much is left on each provider's plan, and this computer's memory while it runs low. */
import type { PlanUsage } from "../../src/shared/models";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { DashboardState } from "../dashboard-state";
import { providerOrg } from "../labels";
import { GaugeCell, GaugeTile } from "./gauge-tile";
import { MemoryCard } from "./memory-card";
import { OrgIcon } from "./org-icon";
import { accountTags, NO_PLANS, PlanNote, PlanTile, PlanTiles, planGauge } from "./plan-usage";

/** A provider with several accounts: the gauge of the account omp routes to (its first by priority that is not used up, else its tightest), which opens a row per account. */
function ProviderTile({ plans }: { plans: readonly PlanUsage[] }) {
	const tags = accountTags(plans);
	const gauges = plans.map(plan => planGauge(plan, tags.get(plan)));
	const routed = plans.findIndex((plan, index) => (plan.routing ? plan.routing.state !== "exhausted" : gauges[index].tone !== "out"));
	const tightest = gauges.filter(gauge => gauge.left !== null).sort((a, b) => (a.left ?? 1) - (b.left ?? 1))[0] ?? gauges[0];
	const shown = routed === -1 ? tightest : gauges[routed];
	const { name, provider } = plans[0];
	return (
		<Popover>
			<PopoverTrigger
				render={
					<GaugeTile
						as="button"
						label={`${name} usage, ${plans.length} accounts: ${shown.label}`}
						fill={shown.left}
						tone={shown.tone}
						icon={<OrgIcon org={providerOrg(provider)} className="size-3.5" fallback={<span className="text-3xs font-medium">{name.slice(0, 2)}</span>} />}
						value={shown.value}
						caption={name}
					/>
				}
			/>
			<PopoverContent side="right" align="end" aria-label={`${name} accounts`} className="w-80 max-w-[calc(100vw-2rem)] p-2">
				<ul aria-label={`${name} accounts`} className="flex flex-col gap-0.5 text-xs">
					<PlanTiles plans={plans} />
				</ul>
			</PopoverContent>
		</Popover>
	);
}

/** Two gauges a row, one per provider, so the roster keeps its height however many accounts there are; a provider's only account opens its card at once. */
export function SidebarUsage({ usage }: { usage: DashboardState["usage"] }) {
	const plans = usage?.error === null ? usage.plans : NO_PLANS;
	const providers = [...Map.groupBy(plans, plan => plan.provider)];
	return (
		<div className="shrink-0 border-t border-border px-2 py-1.5 text-xs">
			{plans.length === 0 && (
				<div className="px-1.5 py-1">
					<PlanNote usage={usage} />
				</div>
			)}
			{providers.length > 0 && (
				<ul aria-label="Plan usage" className={cn("grid gap-x-1 gap-y-0.5", providers.length > 1 && "grid-cols-2")}>
					{providers.map(([provider, group]) => (
						<GaugeCell key={provider}>
							{group.length === 1 ? <PlanTile plan={group[0]} gauge={{ ...planGauge(group[0], undefined), caption: group[0].name }} /> : <ProviderTile plans={group} />}
						</GaugeCell>
					))}
				</ul>
			)}
			<MemoryCard />
		</div>
	);
}
