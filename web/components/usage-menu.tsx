import { IconChip } from "central-icons";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import type { IconComponent, IconComponentProps } from "@/lib/icon-context";
import { cn } from "@/lib/utils";
import type { PlanUsage } from "../../src/shared/models";
import type { DashboardState } from "../dashboard-state";
import { providerOrg } from "../labels";
import { PRESSURE_LABEL, PRESSURE_TONE, resourcesStore } from "../resources";
import { TONE_CLASS, type Tone } from "./gauge-tile";
import { MemoryCard } from "./memory-card";
import { OrgIcon } from "./org-icon";
import { accountTags, NO_PLANS, PlanNote, PlanTiles, planGauge } from "./plan-usage";

/** The note on plan usage, then one bar row per plan account. */
export function UsageList({ usage, plans }: { usage: DashboardState["usage"]; plans?: readonly PlanUsage[] }) {
	const shown = plans ?? (usage?.error === null ? usage.plans : NO_PLANS);
	return (
		<div className="flex flex-col gap-2 text-xs">
			<PlanNote usage={usage} />
			{shown.length > 0 && (
				<ul aria-label="Plan usage" className="flex flex-col gap-0.5">
					<PlanTiles plans={shown} />
				</ul>
			)}
		</div>
	);
}

/** A header button: an icon and a figure in its tone, a dash without one, then `unit`, the word after the figure, which the narrowest phones leave out; its tooltip names it in full, and it opens `children` in a popover. */
function UsageButton({ icon, value, unit, tone, label, children }: { icon: IconComponent; value: string | null; unit?: string; tone: Tone; label: string; children: ReactNode }) {
	const [open, setOpen] = useState(false);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<Tooltip content={label} side="bottom" forceOpen={open ? false : undefined}>
				<PopoverTrigger
					render={
						<Button variant="ghost" size="compact" leadingIcon={icon} aria-label={label} active={open} className="tabular-nums max-phone:px-1">
							{value === null ? <span className="text-muted-foreground">—</span> : <span className={cn("font-medium", TONE_CLASS[tone].text)}>{value}{unit && <span className="max-[420px]:hidden"> {unit}</span>}</span>}
						</Button>
					}
				/>
			</Tooltip>
			<PopoverContent align="end" className="w-80 p-2">
				{children}
			</PopoverContent>
		</Popover>
	);
}

const orgIcons = new Map<string, IconComponent>();
/** A provider's logo as a button icon, made once per provider so the button keeps one component. */
function orgIcon(org: string): IconComponent {
	let icon = orgIcons.get(org);
	if (!icon) {
		icon = ({ className }: IconComponentProps) => <OrgIcon org={org} className={cn("size-3.5", className)} fallback={<IconChip className={className} />} />;
		orgIcons.set(org, icon);
	}
	return icon;
}

/** This Mac's memory, only while it is under pressure: at normal pressure, or with no reading, the header leaves it out. */
function MemoryButton() {
	const reading = resourcesStore.usePolling().read?.data.reading ?? null;
	if (reading === null || reading.pressure === "normal" || reading.pressure === "unknown" || reading.totalBytes <= 0) return null;
	const used = Math.round((1 - reading.availableBytes / reading.totalBytes) * 100);
	return (
		<UsageButton icon={IconChip} value={`${used}%`} unit="used" tone={PRESSURE_TONE[reading.pressure]} label={`Memory: ${PRESSURE_LABEL[reading.pressure]} pressure, ${used}% in use`}>
			<ul aria-label="Memory" className="flex flex-col gap-0.5 text-xs">
				<MemoryCard />
			</ul>
		</UsageButton>
	);
}

/** The window header's usage buttons: one per plan provider, with the share left of the account omp routes to (its first by priority that is not used up, else its tightest), then this Mac's memory while it is under pressure. */
export function UsageMenu({ usage }: { usage: DashboardState["usage"] }) {
	const plans = usage?.error === null ? usage.plans : NO_PLANS;
	const tags = accountTags(plans);
	const byProvider = Map.groupBy(plans, plan => plan.provider);
	return (
		<div className="flex items-center gap-0.5">
			{plans.length === 0 && (
				<UsageButton icon={IconChip} value={null} tone={usage?.error ? "out" : "ok"} label="Plan usage">
					<UsageList usage={usage} />
				</UsageButton>
			)}
			{[...byProvider].map(([provider, group]) => {
				const gauges = group.map(plan => planGauge(plan, tags.get(plan)));
				const routed = group.findIndex((plan, index) => (plan.routing ? plan.routing.state !== "exhausted" : gauges[index].tone !== "out"));
				const tightest = gauges.filter(gauge => gauge.left !== null).sort((a, b) => (a.left ?? 1) - (b.left ?? 1))[0] ?? gauges[0];
				const shown = routed === -1 ? tightest : gauges[routed];
				return (
					<UsageButton key={provider} icon={orgIcon(providerOrg(provider))} value={shown.value} unit={shown.value?.endsWith("%") ? "left" : undefined} tone={shown.tone} label={`${provider} usage: ${shown.label}`}>
						<UsageList usage={usage} plans={group} />
					</UsageButton>
				);
			})}
			<MemoryButton />
		</div>
	);
}
