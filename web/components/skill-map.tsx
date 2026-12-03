import { Meter, MeterIndicator, MeterTrack } from "@ui-sdk/react/meter";
import { SKILL_LEVELS, type SkillMap } from "../../src/shared/session-visuals";
import { cn } from "@/lib/utils";

const TOP_LEVEL = SKILL_LEVELS.length - 1;

/** A learner's skill map: how far along the whole topic is, then each subskill's level out of 5, the one in focus marked. */
export function SkillMapView({ map }: { map: SkillMap }) {
	const overall = Math.round((map.subskills.reduce((sum, { level }) => sum + level, 0) / (map.subskills.length * TOP_LEVEL)) * 100);
	return (
		<div className="flex flex-col gap-3 font-sans text-sm">
			<Meter value={overall} aria-label="Overall" className="flex items-center gap-3 px-2">
				<span aria-hidden className="text-muted-foreground">Overall</span>
				<MeterTrack className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/6">
					<MeterIndicator className="h-full rounded-full bg-primary" />
				</MeterTrack>
				<span aria-hidden className="font-medium tabular-nums">{overall}%</span>
			</Meter>
			{/* A `div` list, since the message's Markdown styles every `ul` and `p` inside it with bullets and margins. */}
			<div role="list" className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-y-0.5 max-phone:grid-cols-[minmax(0,1fr)_auto_auto]">
				{map.subskills.map(({ name, level, focus }, index) => (
					<div role="listitem" key={index} className={cn("col-span-full grid grid-cols-subgrid items-center gap-x-3 rounded-md px-2 py-1.5", focus && "bg-accent")}>
						<span className={cn("min-w-0 break-words", focus && "font-medium")}>
							{name}
							{focus && <span className="ml-2 text-xs font-normal text-muted-foreground">Focus</span>}
						</span>
						<Meter value={level} max={TOP_LEVEL} aria-label={name} getValueLabel={() => `${level} of ${TOP_LEVEL}, ${SKILL_LEVELS[level]}`} className="flex gap-0.5">
							{Array.from({ length: TOP_LEVEL }, (_, segment) => (
								<span key={segment} aria-hidden className={cn("h-2 w-4 rounded-[2px]", segment < level ? "bg-primary" : "bg-foreground/8")} />
							))}
						</Meter>
						<span aria-hidden className="text-right tabular-nums text-muted-foreground">
							{level}/{TOP_LEVEL}
						</span>
						<span aria-hidden className="text-muted-foreground first-letter:uppercase max-phone:hidden">
							{SKILL_LEVELS[level]}
						</span>
					</div>
				))}
			</div>
			{map.note && <div className="px-2 text-xs text-muted-foreground">{map.note}</div>}
		</div>
	);
}
