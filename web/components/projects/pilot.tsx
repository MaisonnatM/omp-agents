/**
 * A project's Pilot, on the plan's progress line: **Start Pilot** starts a Pilot session, which runs the plan to done on its
 * own, and shows while the project has no Pilot or its session is gone. While it has one, even one the dashboard stopped while idle, a
 * link to that session, who it waits on ({@link pilotWait}), **Stop Pilot** or **Resume Pilot**, and, unless stopped, how many
 * step sessions it keeps going at once. Why a start failed shows on its own line, {@link PilotStartError}, under the controls. A session already in the
 * project becomes its Pilot with **Make Pilot** on its row of the Sessions card, {@link useMakePilot}.
 * A paired machine's project shows {@link RemotePilot} instead, since its Pilot starts and stops on that machine.
 */
import { useState } from "react";
import { MAX_PILOT_SESSIONS, planProgress, type Project, type ProjectPilot } from "../../../src/shared/projects";
import { endSleeps } from "../../../src/shared/sessions";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { startPilot } from "../../api";
import { type KnownSessions, sessionLabel } from "../../labels";
import { type Action, useAction } from "../../use-action";
import { ERROR_TEXT } from "../form-dialog";
import { FIELD } from "../form-field";
import { type OnProjectChange, SessionLink } from "./parts";
import { pilotWait } from "./pilot-wait";

/** The start of a new Pilot session on project `projectId`, which {@link PilotControls} runs and {@link PilotStartError} reports. */
export const usePilotStart = (projectId: string): Action<[]> => useAction(async () => void (await startPilot(projectId)), null);

/** Making a session already in project `projectId` its Pilot, which tells that session, resuming it when it ended; a failure toasts. */
export const useMakePilot = (projectId: string): Action<[sessionId: string]> => useAction(async (sessionId: string) => void (await startPilot(projectId, sessionId)), "Cannot make the session the Pilot");

export function PilotControls({ project, sessions, start, onChange }: { project: Project; sessions: KnownSessions; start: Action<[]>; onChange: OnProjectChange }) {
	const projectId = project.id;
	const { pilot } = project;
	const session = pilot && { id: pilot.sessionId, ...sessionLabel(pilot.sessionId, sessions) };
	const waits = session && !session.host && sessions.past.some(past => past.sessionId === session.id && past.ended !== null && endSleeps(past.ended));
	if (!pilot || !session || (!session.host && !waits))
		return (
			<div className="flex shrink-0 flex-wrap items-center gap-2">
				<Tooltip content="Start a session that runs the plan to done on its own">
					<Button {...activityControl("projects.pilot.start")} variant="outline" size="compact" loading={start.pending} onClick={() => start.run()}>
						Start Pilot
					</Button>
				</Tooltip>
			</div>
		);
	const set = (change: Partial<ProjectPilot>): void => onChange({ op: "set-pilot", projectId, pilot: { ...pilot, ...change } });
	const wait = pilotWait(project, sessions.hosts);
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-2">
			<SessionLink session={session} label="Pilot session" idle="idle" />
			{wait && <span className="text-xs text-muted-foreground">{wait}</span>}
			{!pilot.paused && <SessionsAtOnce value={pilot.maxSessions} onChange={maxSessions => set({ maxSessions })} />}
			<Tooltip content={pilot.paused ? "Let the Pilot start step sessions again" : "Start no more step sessions; running ones finish"}>
				<Button {...activityControl("projects.pilot.pause")} variant="outline" size="compact" onClick={() => set({ paused: !pilot.paused })}>
					{pilot.paused ? "Resume Pilot" : "Stop Pilot"}
				</Button>
			</Tooltip>
		</div>
	);
}

/** A paired machine's Pilot, to look at: a link to its session while it runs, and who it waits on; nothing once it ended with the plan done. */
export function RemotePilot({ project, sessions }: { project: Project; sessions: KnownSessions }) {
	const { pilot } = project;
	if (!pilot) return null;
	const session = { id: pilot.sessionId, ...sessionLabel(pilot.sessionId, sessions) };
	const { done, total } = planProgress(project.steps);
	if (!session.host && total > 0 && done === total) return null;
	const wait = pilotWait(project, sessions.hosts);
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-2">
			{session.host ? <SessionLink session={session} label="Pilot session" /> : <span className="text-xs text-muted-foreground">Pilot not running now</span>}
			{wait && <span className="text-xs text-muted-foreground">{wait}</span>}
		</div>
	);
}

/** Why the last **Start Pilot** failed, on a line of its own; nothing once it did not. */
export function PilotStartError({ error }: { error: string | null }) {
	if (error === null) return null;
	return (
		<p role="alert" className={ERROR_TEXT}>
			Cannot start the Pilot: {error}
		</p>
	);
}

/** How many step sessions the Pilot runs at once: a whole number from 1 to 12 saves on Enter or on leaving the field; Escape, or any other text, shows the saved one again. */
function SessionsAtOnce({ value, onChange }: { value: number; onChange: (value: number) => void }) {
	const [draft, setDraft] = useState<string | null>(null);
	const commit = () => {
		const count = Number(draft);
		if (draft !== null && Number.isInteger(count) && count >= 1 && count <= MAX_PILOT_SESSIONS && count !== value) onChange(count);
		setDraft(null);
	};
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
					onChange={event => setDraft(event.target.value)}
					onBlur={commit}
					onKeyDown={event => {
						if (event.key === "Enter") commit();
						else if (event.key === "Escape") setDraft(null);
					}}
					className={cn(FIELD, "w-14 tabular-nums")}
				/>
			</label>
		</Tooltip>
	);
}
