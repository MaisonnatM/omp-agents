/** Settings › Resources' memory over the last day, drawn with `recharts`, a chunk of its own the tab loads on first use. */
import { Area, AreaChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts";
import type { ResourceSample } from "../../../src/shared/resources";
import { type ChartConfig, ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";

const CONFIG: ChartConfig = {
	used: { label: "In use", color: "var(--chart-1)" },
	swap: { label: "Swap", color: "var(--chart-2)" },
};

const GB = 1024 ** 3;
const TIME = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const gigabytes = (bytes: number): number => Math.round((bytes / GB) * 10) / 10;
const MINUTE = 60_000;
const TICK_STEPS = [5, 10, 15, 30, 60, 120, 180, 240, 360, 720].map(minutes => minutes * MINUTE);
const MAX_TICKS = 6;

/**
 * Round local times between `from` and `to`, at most about {@link MAX_TICKS}. Left to pick its own, recharts measures
 * a label per sample to drop overlapping ones, and each measure lays out the whole page: seconds of freeze.
 */
function timeTicks(from: number, to: number): number[] {
	const step = TICK_STEPS.find(step => (to - from) / step <= MAX_TICKS) ?? TICK_STEPS.at(-1)!;
	const offset = new Date(from).getTimezoneOffset() * MINUTE;
	const ticks: number[] = [];
	for (let at = Math.ceil((from + offset) / step) * step - offset; at <= to; at += step) ticks.push(at);
	return ticks;
}

export function ResourcesChart({ samples }: { samples: ResourceSample[] }) {
	const data = samples
		.filter(({ reading }) => reading.pressure !== "unknown")
		.map(({ at, reading }) => ({ at, used: gigabytes(reading.totalBytes - reading.availableBytes), swap: gigabytes(reading.swapUsedBytes) }));
	const jetsam = samples.flatMap(({ jetsam }) => jetsam);
	const total = gigabytes(samples.at(-1)?.reading.totalBytes ?? 0);
	return (
		<ChartContainer config={CONFIG} role="figure" aria-label="Memory in use and swap over the last 24 hours, with each Jetsam event marked" className="aspect-auto h-56 w-full">
			<AreaChart accessibilityLayer data={data} margin={{ top: 8, left: 4, right: 12 }}>
				{/* Recharts lays out vertical lines even when `vertical` is off, measuring a label per sample; an empty generator skips that. */}
				<CartesianGrid vertical={false} verticalCoordinatesGenerator={() => []} />
				<XAxis dataKey="at" type="number" scale="time" domain={["dataMin", "dataMax"]} ticks={timeTicks(data[0]?.at ?? 0, data.at(-1)?.at ?? 0)} interval={0} tickFormatter={at => TIME.format(at)} tickLine={false} axisLine={false} tickMargin={10} />
				<YAxis tickLine={false} axisLine={false} tickMargin={8} width={60} interval={0} tickFormatter={gb => `${gb}\u00a0GB`} domain={[0, total || "auto"]} />
				<ChartLegend content={<ChartLegendContent />} />
				<ChartTooltip content={<ChartTooltipContent labelFormatter={(_, payload) => TIME.format(payload[0]?.payload.at)} />} />
				<Area dataKey="used" type="monotone" stroke="var(--color-used)" fill="var(--color-used)" fillOpacity={0.25} isAnimationActive={false} />
				<Area dataKey="swap" type="monotone" stroke="var(--color-swap)" fill="var(--color-swap)" fillOpacity={0.25} isAnimationActive={false} />
				{jetsam.map(event => (
					<ReferenceLine key={event.at} x={event.at} stroke="var(--destructive)" strokeDasharray="3 3" label={{ value: "Jetsam", position: "insideTopRight", fontSize: 10 }} />
				))}
			</AreaChart>
		</ChartContainer>
	);
}
