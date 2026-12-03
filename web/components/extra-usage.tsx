/** Extra usage, the Settings › Models switch that keeps a full Claude allowance on Claude for every session. */
import { useId } from "react";
import { putJson, settingsUrl } from "../api";
import { activityControl } from "../activity";
import { useEditableRead } from "../editable-read";
import { ErrorText, Section } from "./settings/editor";
import { ToggleSwitch } from "./toggle-switch";

interface ExtraUsage {
	on: boolean;
}

/** On parks the fallback lists, so a full Claude allowance stays on Claude and bills extra usage; the switch flips at once and rolls back on a refusal. */
export function ExtraUsageSection() {
	const url = settingsUrl("/extra-usage", null);
	const read = useEditableRead<ExtraUsage>(url);
	const labelId = useId();
	const hintId = useId();
	return (
		<Section title="Extra usage">
			<div className="flex items-start justify-between gap-4">
				<div className="min-w-0 space-y-0.5">
					<p id={labelId} className="text-sm">
						Stay on Claude when its allowance is full
					</p>
					<p id={hintId} className="text-xs text-muted-foreground">
						Bills extra usage instead of moving to the fallback list. Every session uses this. Claude has to have extra usage turned on, or the turn stops.
					</p>
				</div>
				<ToggleSwitch
					{...activityControl("composer.extra-usage")}
					aria-labelledby={labelId}
					aria-describedby={hintId}
					checked={read.data?.on ?? false}
					disabled={read.data === null}
					onCheckedChange={on => void read.edit({ on }, () => putJson<ExtraUsage>(url, { on }))}
				/>
			</div>
			{read.error !== null && <ErrorText>Could not read extra usage: {read.error}</ErrorText>}
			{read.saveError !== null && <ErrorText>Not saved: {read.saveError}</ErrorText>}
		</Section>
	);
}
