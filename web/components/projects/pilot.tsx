/**
 * A project's Pilot, beside Up next: **Start Pilot** starts a Pilot session, which runs the plan to done on its own. Once
 * the project has one, a link to that session, **Stop Pilot** or **Resume Pilot**, and, while it runs, how many step
 * sessions it keeps going at once.
 */
import { useState } from "react";
import { MAX_PILOT_SESSIONS, type Project, type ProjectPilot } from "../../../src/shared/projects";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { startPilot } from "../../api";
import { type KnownSessions, sessionLabel } from "../../labels";
import { useAction } from "../../use-action";
import { ERROR_TEXT } from "../form-dialog";
import { FIELD } from "../form-field";
import { type OnProjectChange, SessionLink } from "./parts";

export function PilotControls({ project, sessions, onChange }: { project: Project; sessions: KnownSessions; onChange: OnProjectChange }) {
	const projectId = project.id;
	const pilot = project.pilot;
	const start = useAction(async () => void (await startPilot(projectId)), null);
	if (!pilot)
		return (
			<div className="flex shrink-0 flex-wrap items-center gap-2">
				{start.error && (
					<span role="alert" className={ERROR_TEXT}>
						Cannot start the Pilot: {start.error}
					</span>
				)}
				<Tooltip content="Start a session that runs the plan to done on its own">
					<Button {...activityControl("projects.pilot.start")} variant="outline" size="compact" loading={start.pending} onClick={() => start.run()}>
						Start Pilot
					</Button>
				</Tooltip>
			</div>
		);
	const set = (change: Partial<ProjectPilot>): void => onChange({ op: "set-pilot", projectId, pilot: { ...pilot, ...change } });
	return (
		<div className="flex shrink-0 flex-wrap items-center gap-2">
			<SessionLink session={{ id: pilot.sessionId, ...sessionLabel(pilot.sessionId, sessions) }} label="Pilot session" />
			{!pilot.paused && <SessionsAtOnce value={pilot.maxSessions} onChange={maxSessions => set({ maxSessions })} />}
			<Tooltip content={pilot.paused ? "Let the Pilot start step sessions again" : "Start no more step sessions; running ones finish"}>
				<Button {...activityControl("projects.pilot.pause")} variant="outline" size="compact" onClick={() => set({ paused: !pilot.paused })}>
					{pilot.paused ? "Resume Pilot" : "Stop Pilot"}
				</Button>
			</Tooltip>
		</div>
	);
}

/** How many step sessions the Pilot runs at once: each whole number from 1 to 12 typed or stepped to saves; leaving the field shows the saved one. */
function SessionsAtOnce({ value, onChange }: { value: number; onChange: (value: number) => void }) {
	const [draft, setDraft] = useState<string | null>(null);
	return (
		<Tooltip content="How many step sessions the Pilot runs at once">
			<label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
				Sessions at once
				<input
					{...activityControl("projects.pilot.sessions")}
					type="number"
					inputMode="numeric"
					min={1}
					max={MAX_PILOT_SESSIONS}
					step={1}
					value={draft ?? String(value)}
					onChange={event => {
						const text = event.target.value;
						setDraft(text);
						const count = Number(text);
						if (Number.isInteger(count) && count >= 1 && count <= MAX_PILOT_SESSIONS && count !== value) onChange(count);
					}}
					onBlur={() => setDraft(null)}
					className={cn(FIELD, "w-14 tabular-nums")}
				/>
			</label>
		</Tooltip>
	);
}
