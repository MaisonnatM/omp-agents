/** The routines down the left of the Routines page, every Workspace's or one's: a header with **Filter** by Workspace and New routine, then a line per routine, the open one marked. */
import { IconFolder1, IconPlusSmall } from "central-icons";
import type { KeyboardEvent } from "react";
import { type Routine, runsHere } from "../../../src/routines";
import { type Workspace, workspaceName } from "../../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { MenuRadioGroup, MenuRadioItem } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { hashForRoutines } from "../../routing";
import { shortcutLabels, useShortcuts } from "../../shortcuts";
import { type FilterField, ListFilterBar } from "../list-filter-bar";
import { workspaceLabel } from "../workspace-picker";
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

/** **Filter**'s one field: the Workspace whose routines show, one picked or none for every Workspace's. */
function workspaceField(filter: string | null, workspaces: Workspace[]): FilterField {
	const pick = (cwd: string | null): void => void (location.hash = hashForRoutines(cwd));
	return {
		id: "workspace",
		label: "Workspace",
		icon: IconFolder1,
		active: filter !== null,
		offered: workspaces.length > 0,
		verb: "is",
		value: filter === null ? "" : workspaceName(workspaceLabel(filter, workspaces)),
		full: filter,
		clear: () => pick(null),
		items: (
			<MenuRadioGroup value={filter ?? ""} onValueChange={(cwd: string) => pick(cwd)}>
				{workspaces.map(({ cwd, cwdDisplay }) => (
					<MenuRadioItem {...activityControl("routines.filter.workspace")} key={cwd} value={cwd} closeOnSelect>
						{workspaceName(cwdDisplay)}
					</MenuRadioItem>
				))}
			</MenuRadioGroup>
		),
	};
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
			<ListFilterBar
				className="border-b border-border px-3 py-3 handheld:min-h-(--page-header-height) handheld:py-1.5 handheld:pl-[calc(0.75rem+var(--sidebar-toggle-clearance))]"
				tabs={
					<div className="min-w-0 flex-1">
						<h2 id="routines-sidebar-title" className="text-sm font-medium handheld:text-base">
							Routines
						</h2>
						<p className="truncate text-xs text-muted-foreground tabular-nums">
							{runningHere} of {routines.length} on schedule
						</p>
					</div>
				}
				fields={[workspaceField(filter, workspaces)]}
				filtering={filter !== null}
				controls={{ filter: "routines.filter", clear: "routines.filter.clear" }}
				onClearAll={() => (location.hash = hashForRoutines(null))}
				display={
					<Tooltip content="Make a new routine" shortcut={shortcutLabels("routinesNew")}>
						<Button {...activityControl("routines.new")} variant="outline" size="compact" leadingIcon={IconPlusSmall} render={<a href={hashForRoutines(filter, { kind: "new" })} />}>New</Button>
					</Tooltip>
				}
			/>
			{routines.length === 0 ? (
				<p className="px-3 py-6 text-sm text-pretty text-muted-foreground">
					{filter === null ? "No routines yet." : "No routines in this Workspace."} A routine starts a session in its Workspace on its schedules or its triggers.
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
