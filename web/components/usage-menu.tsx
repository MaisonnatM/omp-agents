import { IconChip } from "central-icons";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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

/** A header button: an icon and a figure in its tone, which opens `children` in a popover. */
function UsageButton({ icon, value, tone, label, children }: { icon: IconComponent; value: string | null; tone: Tone; label: string; children: ReactNode }) {
	return (
		<Popover>
			<PopoverTrigger
				render={
					<Button variant="ghost" size="compact" leadingIcon={icon} aria-label={label} className="tabular-nums">
						<span className={cn("font-medium", TONE_CLASS[tone].text)}>{value ?? "—"}</span>
					</Button>
				}
			/>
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

function MemoryButton() {
	const reading = resourcesStore.usePolling().read?.data.reading ?? null;
	const known = reading !== null && reading.pressure !== "unknown" && reading.totalBytes > 0;
	const used = known ? Math.round((1 - reading.availableBytes / reading.totalBytes) * 100) : null;
	const pressure = reading?.pressure ?? "unknown";
	return (
		<UsageButton icon={IconChip} value={used === null ? null : `${used}%`} tone={PRESSURE_TONE[pressure]} label={`Memory: ${PRESSURE_LABEL[pressure]} pressure${used === null ? "" : `, ${used}% in use`}`}>
			<ul aria-label="Memory" className="flex flex-col gap-0.5 text-xs">
				<MemoryCard />
			</ul>
		</UsageButton>
	);
}

/** The window header's usage buttons: one per plan provider, with its tightest account's share left, then this Mac's memory. */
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
				const tightest = gauges.filter(gauge => gauge.left !== null).sort((a, b) => (a.left ?? 1) - (b.left ?? 1))[0] ?? gauges[0];
				return (
					<UsageButton key={provider} icon={orgIcon(providerOrg(provider))} value={tightest.value} tone={tightest.tone} label={`${provider} usage: ${tightest.label}`}>
						<UsageList usage={usage} plans={group} />
					</UsageButton>
				);
			})}
			<MemoryButton />
		</div>
	);
}
