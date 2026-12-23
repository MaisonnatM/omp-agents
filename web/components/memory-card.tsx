/** The sidebar foot's memory row, only while this computer's memory is under pressure: memory in use and swap, which opens Settings › Resources. */
import { IconChip } from "central-icons";
import { formatBytes } from "../labels";
import { PRESSURE_LABEL, PRESSURE_TONE, resourcesStore } from "../resources";
import { hashForSettings } from "../routing";
import { GaugeCell, GaugeTile } from "./gauge-tile";

export function MemoryCard() {
	const reading = resourcesStore.usePolling().read?.data.reading ?? null;
	if (reading === null || reading.pressure === "normal" || reading.pressure === "unknown" || reading.totalBytes <= 0) return null;
	const used = 1 - reading.availableBytes / reading.totalBytes;
	const percent = `${Math.round(used * 100)}%`;
	const swap = `, swap ${formatBytes(reading.swapUsedBytes)}`;
	return (
		<ul aria-label="Memory" className="mt-0.5">
			<GaugeCell>
				<GaugeTile
					as="button"
					label={`Memory: ${PRESSURE_LABEL[reading.pressure]} pressure, ${percent} in use${swap}. Opens Resources.`}
					fill={used}
					tone={PRESSURE_TONE[reading.pressure]}
					icon={<IconChip className="size-3.5" />}
					caption={`Memory ${PRESSURE_LABEL[reading.pressure].toLowerCase()}${swap}`}
					value={percent}
					onClick={() => {
						location.hash = hashForSettings("resources");
					}}
				/>
			</GaugeCell>
		</ul>
	);
}
