/** The sidebar's search line: the session search, the workspace filter, and New session. */
import { IconEditBig, IconFilter1, IconFlag1, IconFolder1, IconSettingsGear1 } from "central-icons";
import { useMemo, useState } from "react";
import type { RosterHost } from "../../src/shared/sessions";
import { type Workspace, workspaceName } from "../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { groupAttention, ROLLUP_LABELS } from "../attention";
import { ALL_WORKSPACES, sessionsWaiting } from "../labels";
import { useModulesOff } from "../modules-off";
import { type MachineGroup, remoteInWorkspace, workspaceOf } from "../sessions";
import { shortcutLabels, useShortcuts } from "../shortcuts";
import { CommandPicker, type PickerItem } from "./command-picker";
import { CountPill } from "./count-pill";
import { useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { createProject } from "./projects/new-project";
import { SidebarSearch } from "./sidebar-search";
import { StatusDot } from "./status-dot";
import { toasts } from "./toaster";
import { workspaceItems } from "./workspace-picker";

interface WorkspaceFilterProps {
	/** The workspaces, as {@link listWorkspaces} lists them. */
	workspaces: Workspace[];
	/** Every visible live session, whatever the picked workspace: the picker counts the ones waiting on you in each workspace. */
	hosts: RosterHost[];
	/** The paired machines, whose sessions count in the workspace of the same name, as the roster lists them. */
	machines: readonly MachineGroup[];
	onPick: (cwd: string | null) => void;
}

/**
 * The filter button: scopes the roster to one workspace's sessions, or to all of them, and holds the picked one's
 * actions. A dot says sessions wait on you in the other workspaces, which the scoped roster hides.
 */
function WorkspaceFilter({ workspaces, hosts, machines, onPick }: WorkspaceFilterProps) {
	const [open, setOpen] = useState(false);
	const { changeModule, workspaceSettings } = useDashboardActions();
	const { connected, scope: { workspace: current } } = useDashboardStatus();
	const [modulesOff] = useModulesOff();
	useShortcuts({ workspace: () => setOpen(shown => !shown) });
	const selected = workspaces.find(workspace => workspace.cwd === current);
	const label = selected ? workspaceName(selected.cwdDisplay) : ALL_WORKSPACES;
	const { attention, total } = useMemo(() => {
		const own = Map.groupBy(hosts, host => workspaceOf(host).cwd);
		const remote = machines.flatMap(machine => machine.hosts);
		return {
			attention: new Map(workspaces.map(workspace => [workspace.cwd, groupAttention([...(own.get(workspace.cwd) ?? []), ...remoteInWorkspace(remote, workspace)])])),
			total: groupAttention([...hosts, ...remote]).waiting,
		};
	}, [hosts, machines, workspaces]);
	const elsewhere = current === null ? 0 : total - (attention.get(current)?.waiting ?? 0);
	const pick = (cwd: string | null): void => {
		if (cwd !== current) onPick(cwd);
	};
	const actions: PickerItem[] = [];
	if (selected) {
		const { cwd } = selected;
		const settings = workspaceSettings(cwd);
		if (!modulesOff.has("projects")) actions.push({ value: "New project", label: "New project", icon: IconFlag1, disabled: !connected, onSelect: () => createProject(changeModule, cwd) });
		if (settings) actions.push({ value: "Workspace settings", label: "Workspace settings", icon: IconSettingsGear1, onSelect: settings });
		actions.push({
			value: "Copy path",
			label: "Copy path",
			icon: IconFolder1,
			onSelect: () => void navigator.clipboard.writeText(cwd).then(() => toasts({ title: "Copied the path", description: cwd })),
		});
	}

	return (
		<CommandPicker
			trigger={
				<span className="relative flex">
					<IconFilter1 className="size-3.5" />
					{elsewhere > 0 && <span aria-hidden className="absolute top-0 right-0 size-1.5 rounded-full bg-info" />}
				</span>
			}
			chevron={false}
			control="sidebar.workspace"
			tooltip={elsewhere > 0 ? `${selected?.cwdDisplay ?? ALL_WORKSPACES}. ${sessionsWaiting(elsewhere)} in other workspaces` : (selected?.cwdDisplay ?? ALL_WORKSPACES)}
			shortcut="workspace"
			ariaLabel={`Show sessions from: ${label}${elsewhere > 0 ? `, ${sessionsWaiting(elsewhere)} in other workspaces` : ""}`}
			className={cn("relative size-7 shrink-0 px-0 pointer-coarse:size-11", selected ? "bg-foreground/[0.07] text-foreground" : "text-muted-foreground")}
			search={{ label: "Search workspaces" }}
			width="md"
			open={open}
			onOpenChange={setOpen}
			list={{
				kind: "ready",
				groups: [
					{ key: "all", items: [{ value: ALL_WORKSPACES, label: ALL_WORKSPACES, selected: current === null, onSelect: () => pick(null) }] },
					{ key: "actions", heading: label, items: actions },
					{
						key: "workspaces",
						heading: "Workspaces",
						items: workspaceItems(workspaces, current, workspace => pick(workspace.cwd)).map(item => {
							const { rollup = null, waiting = 0 } = attention.get(item.value) ?? {};
							return {
								...item,
								label: (
									<span className="flex min-w-0 flex-1 items-center gap-2">
										{item.label}
										{rollup && <StatusDot status={rollup} label={ROLLUP_LABELS[rollup]} />}
										{waiting > 0 && (
											<>
												<CountPill count={waiting} />
												<span className="sr-only">{`, ${sessionsWaiting(waiting)}`}</span>
											</>
										)}
									</span>
								),
							};
						}),
					},
				],
			}}
			empty="No workspace matches."
		/>
	);
}

interface SidebarSearchLineProps extends WorkspaceFilterProps {
	query: string;
	onQuery: (query: string) => void;
}

export function SidebarSearchLine({ query, onQuery, ...filter }: SidebarSearchLineProps) {
	const { openNewSession } = useDashboardActions();
	const current = useDashboardStatus().scope.workspace;
	const selected = filter.workspaces.find(workspace => workspace.cwd === current);
	return (
		<div className="flex shrink-0 items-center gap-0.5 px-2 pt-1 pb-2">
			<div className="min-w-0 flex-1">
				<SidebarSearch label="Filter the sidebar's sessions" placeholder={selected ? `Search ${workspaceName(selected.cwdDisplay)}` : "Search"} query={query} onQuery={onQuery} shortcut="sessionSearch" />
			</div>
			<WorkspaceFilter {...filter} />
			<Tooltip content="New session" shortcut={shortcutLabels("newSession")} side="bottom" delayDuration={QUICK_TOOLTIP_DELAY}>
				<Button variant="ghost" size="icon-compact" className="shrink-0 text-muted-foreground pointer-coarse:size-11" aria-label="New session" onClick={() => openNewSession()}>
					<IconEditBig />
				</Button>
			</Tooltip>
		</div>
	);
}
