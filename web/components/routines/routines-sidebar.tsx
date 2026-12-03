/** The routines down the left of the Routines page, every Workspace's or one's: a header with the Workspace filter and New routine, then a line per routine, the open one marked. */
import { IconPlusSmall } from "central-icons";
import type { KeyboardEvent } from "react";
import { type Routine, runsHere } from "../../../src/routines";
import type { Workspace } from "../../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { hashForRoutines } from "../../routing";
import { shortcutLabels, useShortcuts } from "../../shortcuts";
import { WorkspacePicker } from "../workspace-picker";
import { RoutineListItem, stepIndex } from "./routine-row";

/** Arrow Up and Down, Home and End move between the routines' names. */
function moveBetweenNames(event: KeyboardEvent<HTMLUListElement>): void {
	if (!(event.target instanceof HTMLElement) || !event.target.hasAttribute("data-routine-name")) return;
	const names = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-routine-name]")];
	const index = stepIndex(event.key, names.indexOf(event.target), names.length, "y");
	if (index === null) return;
	event.preventDefault();
	names[index]!.focus();
}

interface RoutinesSidebarProps {
	/** The Workspace whose routines the sidebar lists, `null` for every Workspace's. */
	filter: string | null;
	/** The Workspaces the filter offers. */
	workspaces: Workspace[];
	routines: Routine[];
	/** Why the queued runs wait to start, such as memory pressure; `null` when none waits. */
	held: string | null;
	/** The routine open on the right, `null` for none. */
	openId: string | null;
	className?: string;
}

export function RoutinesSidebar({ filter, workspaces, routines, held, openId, className }: RoutinesSidebarProps) {
	const runningHere = routines.filter(runsHere).length;
	const openAt = routines.findIndex(routine => routine.id === openId);
	// j and k open the next or previous routine, the first or last when none is open; Escape closes the open one.
	const open = (by: 1 | -1): false | undefined => {
		const target = routines[openAt < 0 ? (by === 1 ? 0 : routines.length - 1) : openAt + by];
		if (!target) return false;
		location.hash = hashForRoutines(filter, { kind: "open", id: target.id });
	};
	useShortcuts({
		routinesNext: () => open(1),
		routinesPrevious: () => open(-1),
		routinesNew: () => void (location.hash = hashForRoutines(filter, { kind: "new" })),
		routinesClose: () => (openId === null ? false : void (location.hash = hashForRoutines(filter))),
	});
	return (
		<aside aria-labelledby="routines-sidebar-title" className={cn("flex min-h-0 flex-col border-r border-border", className)}>
			<header className="space-y-2 border-b border-border px-3 py-3">
				<div className="flex items-center gap-3">
					<div className="min-w-0 flex-1">
						<h2 id="routines-sidebar-title" className="text-sm font-medium">
							Routines
						</h2>
						<p className="truncate text-xs text-muted-foreground tabular-nums">
							{runningHere} of {routines.length} on schedule
						</p>
					</div>
					<Tooltip content="Make a new routine" shortcut={shortcutLabels("routinesNew")}>
						<Button {...activityControl("routines.new")} variant="outline" size="compact" leadingIcon={IconPlusSmall} render={<a href={hashForRoutines(filter, { kind: "new" })} />}>New</Button>
					</Tooltip>
				</div>
				<WorkspacePicker cwd={filter} workspaces={workspaces} onPick={next => (location.hash = hashForRoutines(next))} />
			</header>
			{routines.length === 0 ? (
				<p className="px-3 py-6 text-sm text-pretty text-muted-foreground">
					{filter === null ? "No routines yet." : "No routines in this Workspace."} A routine starts a session in its Workspace on its schedules or its triggers. New makes one.
				</p>
			) : (
				<ul onKeyDown={moveBetweenNames} className="min-h-0 flex-1 space-y-px overflow-y-auto p-1.5">
					{routines.map(routine => (
						<RoutineListItem key={routine.id} routine={routine} filter={filter} held={held} open={routine.id === openId} />
					))}
				</ul>
			)}
		</aside>
	);
}
