import { Meter, MeterIndicator, MeterTrack } from "@ui-sdk/react/meter";
import { SKILL_LEVELS, type SkillMap } from "../../src/shared/session-visuals";
import { cn } from "@/lib/utils";

const TOP_LEVEL = SKILL_LEVELS.length - 1;

/** A learner's skill map: how far along the whole topic is, then each subskill's level out of 5 and what it means, the one in focus marked. */
export function SkillMapView({ map }: { map: SkillMap }) {
	const overall = Math.round((map.subskills.reduce((sum, { level }) => sum + level, 0) / (map.subskills.length * TOP_LEVEL)) * 100);
	return (
		<div className="@container flex flex-col gap-3 font-sans text-sm">
			<Meter value={overall} aria-label="Overall" className="flex items-center gap-3">
				<span aria-hidden className="text-muted-foreground">Overall</span>
				<MeterTrack className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10">
					<MeterIndicator className="h-full rounded-full bg-chart-1" />
				</MeterTrack>
				<span aria-hidden className="font-medium tabular-nums">{overall}%</span>
			</Meter>
			{/* A `div` list, since the message's Markdown styles every `ul` and `p` inside it with bullets and margins. */}
			{/* The rows bleed 8px past the text on each side, so the text lines up with the block's title and the focus row's highlight has room. */}
			<div role="list" className="-mx-2 grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-y-0.5 @max-lg:grid-cols-[minmax(0,1fr)_auto_auto]">
				{map.subskills.map(({ name, level, focus }, index) => (
					<div role="listitem" key={index} className={cn("col-span-full grid grid-cols-subgrid items-center gap-x-3 rounded-md px-2 py-1.5", focus && "bg-accent")}>
						<span className="flex min-w-0 flex-col break-words">
							<span className={cn(focus && "font-medium")}>
								{name}
								{focus && <span className="ml-2 text-xs font-normal text-muted-foreground">Focus</span>}
							</span>
							{/* In a block under 512px wide, such as a narrow pane or a phone, the meaning moves under the name, so the name keeps room. */}
							<span aria-hidden className="hidden text-xs text-muted-foreground first-letter:uppercase @max-lg:block">
								{SKILL_LEVELS[level]}
							</span>
						</span>
						<Meter value={level} max={TOP_LEVEL} aria-label={name} getValueLabel={() => `${level} of ${TOP_LEVEL}, ${SKILL_LEVELS[level]}`} className="flex gap-0.5">
							{Array.from({ length: TOP_LEVEL }, (_, segment) => (
								<span key={segment} aria-hidden className={cn("h-2 w-4 rounded-[2px]", segment < level ? "bg-chart-1" : "bg-foreground/10")} />
							))}
						</Meter>
						<span aria-hidden className="text-right tabular-nums text-muted-foreground">
							{level}/{TOP_LEVEL}
						</span>
						<span aria-hidden className="text-muted-foreground first-letter:uppercase @max-lg:hidden">
							{SKILL_LEVELS[level]}
						</span>
					</div>
				))}
			</div>
			{map.note && <div className="text-xs text-muted-foreground">{map.note}</div>}
		</div>
	);
}
