import { IconEyeOpen, IconEyeSlash, IconFolderAddRight, IconFolderOpen, IconShieldCrossed } from "central-icons";
import { type FormEvent, type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { everyWord } from "../../../src/shared/every-word";
import type { TrustChange, TrustedProject } from "../../../src/shared/project-trust";
import { type Workspace, type WorkspaceChange, type WorkspaceList, workspaceName } from "../../../src/shared/workspaces";
import { putJson } from "../../api";
import { writeWorkspace } from "../../reads";
import { DROP_LINE, moveKey, stepTarget, type Where } from "../../order";
import { useAction } from "../../use-action";
import { type DragItem, NO_DRAG, useDragOrder } from "../../use-drag-order";
import { IntegrationList } from "../integrations/integration-row";
import { OrderButton } from "../order-button";
import { SearchField } from "../search-field";
import { Section } from "./editor";

/** The desktop app's bridge, whose folder dialog picks a workspace; absent in a browser, which keeps the typed path alone. */
const desktop = typeof window === "undefined" ? undefined : window.ompDesktop;

/** One workspace's row; `drag` makes it a row you drag to reorder its list. */
function WorkspaceRow({ workspace, note, action, drag = NO_DRAG }: { workspace: Workspace; note: string | null; action: ReactNode; drag?: DragItem }) {
	return (
		<li {...drag.handle} {...drag.target} className={cn("relative flex items-center gap-3 px-4 py-2.5", drag.dragging && "opacity-50", drag.dropAt && DROP_LINE[drag.dropAt])}>
			<div className="min-w-0 flex-1">
				<p className="truncate text-sm font-medium">{workspaceName(workspace.cwdDisplay)}</p>
				<p className="break-all text-xs text-muted-foreground">
					{workspace.cwdDisplay}
					{note && ` · ${note}`}
				</p>
			</div>
			{action}
		</li>
	);
}

interface WorkspacesTabProps {
	/** What the pickers and the sidebar offer, in their order: the ones put in order first, then directories sessions ran in, then the added ones. */
	workspaces: Workspace[];
	list: WorkspaceList<Workspace>;
	trustedProjects: TrustedProject[];
}

/** Sends changes through `write` one at a time: the change under way, and why the last one failed. Every page then hears the list after it over its socket. */
function useChanges<C>(write: (change: C) => Promise<unknown>) {
	const action = useAction(async (next: C, done: () => void) => {
		await write(next);
		done();
	}, null);
	const pending = action.state.kind === "pending" ? action.state.args[0] : null;
	/** Sends `next`, then runs `done` once the server took it. */
	const change = (next: C, done = (): void => {}): void => action.run(next, done);
	return { pending, error: action.error, change };
}

function ChangeError({ error }: { error: string | null }) {
	if (!error) return null;
	return (
		<p role="alert" className="text-xs text-destructive-foreground">
			{error}
		</p>
	);
}

/** The projects whose agent code a start asked about and the user trusted, each a click from asking again. */
function TrustedProjects({ projects }: { projects: TrustedProject[] }) {
	const { pending, error, change } = useChanges<TrustChange>(next => putJson("/api/project-trust", next));
	return (
		<Section title="Trusted projects" meta="Projects whose own agent code, such as extensions, tools, MCP servers, and settings, you trusted when a session started there. A piece that changes asks again.">
			<ChangeError error={error} />
			{projects.length === 0 ? (
				<p className="text-sm text-muted-foreground">No trusted projects yet.</p>
			) : (
				<IntegrationList label="Trusted projects">
					{projects.map(({ root, rootDisplay, pieces }) => (
						<WorkspaceRow
							key={root}
							workspace={{ cwd: root, cwdDisplay: rootDisplay }}
							note={pieces === 1 ? "1 piece of agent code" : `${pieces} pieces of agent code`}
							action={
								<Button variant="ghost" size="compact" leadingIcon={IconShieldCrossed} loading={pending?.root === root} disabled={pending !== null} onClick={() => change({ op: "forget", root })}>
									Stop trusting
								</Button>
							}
						/>
					))}
				</IntegrationList>
			)}
		</Section>
	);
}

/** The directories the pickers and the sidebar offer, a field to add one by path or, in the desktop app, from the folder dialog, a filter over them and the hidden ones, each a click from coming back, and the trusted projects. */
export function WorkspacesTab({ workspaces, list: { added, hidden }, trustedProjects }: WorkspacesTabProps) {
	const drag = useDragOrder();
	const cwds = workspaces.map(({ cwd }) => cwd);
	const place = (cwd: string, target: string, where: Where): void => change({ op: "order", cwds: moveKey(cwds, cwd, target, where) });
	const move = (cwd: string, by: 1 | -1): void => {
		const step = stepTarget(cwds, cwd, by);
		if (step) place(cwd, step.target, step.where);
	};
	const addedCwds = new Set(added.map(entry => entry.cwd));
	const [path, setPath] = useState("");
	const [query, setQuery] = useState("");
	const matches = everyWord(query);
	const shown = workspaces.filter(workspace => matches(workspace.cwdDisplay));
	const shownHidden = hidden.filter(workspace => matches(workspace.cwdDisplay));
	const { pending, error, change } = useChanges<WorkspaceChange>(writeWorkspace);
	const add = (event: FormEvent): void => {
		event.preventDefault();
		change({ op: "add", cwd: path }, () => setPath(""));
	};
	const choose = async (): Promise<void> => {
		const cwd = await desktop?.pickDirectory?.();
		if (cwd) change({ op: "add", cwd });
	};
	return (
		<>
			<Section meta="The directories the directory pickers and the sidebar's workspace picker offer, in the order they list them: drag one, or use its arrows, to move it. Hiding one also hides its sessions from the sidebar and search; a link to one still opens it.">
				<form className="flex flex-wrap items-end gap-2" onSubmit={add}>
					<label className="space-y-1 text-sm">
						Directory
						<input
							value={path}
							onChange={event => setPath(event.target.value)}
							placeholder="~/code/app"
							className="block h-7 w-80 max-w-full rounded-md border border-border bg-transparent px-2"
						/>
					</label>
					<Button type="submit" variant="secondary" size="compact" leadingIcon={IconFolderAddRight} loading={pending?.op === "add"} disabled={pending !== null || path.trim() === ""}>
						Add workspace
					</Button>
					{desktop?.pickDirectory && (
						<Button type="button" variant="ghost" size="compact" leadingIcon={IconFolderOpen} disabled={pending !== null} onClick={() => void choose()}>
							Choose folder…
						</Button>
					)}
				</form>
				<ChangeError error={error} />
				{workspaces.length + hidden.length > 0 && <SearchField label="Filter workspaces" placeholder="Filter workspaces" query={query} onQuery={setQuery} className="min-w-0 flex-1" />}
				{workspaces.length === 0 ? (
					<p className="text-sm text-muted-foreground">No workspaces yet. Start a session or add a directory.</p>
				) : shown.length === 0 ? (
					<p className="text-sm text-muted-foreground">No workspace matches.</p>
				) : (
					<IntegrationList label="Workspaces">
						{shown.map(workspace => (
							<WorkspaceRow
								key={workspace.cwd}
								workspace={workspace}
								note={addedCwds.has(workspace.cwd) ? "Added" : null}
								drag={pending === null ? drag("workspaces", workspace.cwd, (dragged, where) => place(dragged, workspace.cwd, where)) : NO_DRAG}
								action={
									<div className="flex items-center gap-1">
										<OrderButton label={workspaceName(workspace.cwdDisplay)} direction="up" disabled={pending !== null || cwds[0] === workspace.cwd} onClick={() => move(workspace.cwd, -1)} />
										<OrderButton label={workspaceName(workspace.cwdDisplay)} direction="down" disabled={pending !== null || cwds.at(-1) === workspace.cwd} onClick={() => move(workspace.cwd, 1)} />
										<Button variant="ghost" size="compact" leadingIcon={IconEyeSlash} loading={pending?.op === "hide" && pending.cwd === workspace.cwd} disabled={pending !== null} onClick={() => change({ op: "hide", cwd: workspace.cwd })}>
											Hide
										</Button>
									</div>
								}
							/>
						))}
					</IntegrationList>
				)}
			</Section>
			{hidden.length > 0 && (
				<Section title="Hidden" meta="Left out of the pickers and the sidebar, with their sessions.">
					{shownHidden.length === 0 ? (
						<p className="text-sm text-muted-foreground">No hidden workspace matches.</p>
					) : (
						<IntegrationList label="Hidden workspaces">
							{shownHidden.map(workspace => (
								<WorkspaceRow
									key={workspace.cwd}
									workspace={workspace}
									note={null}
									action={
										<Button variant="ghost" size="compact" leadingIcon={IconEyeOpen} loading={pending?.op === "show" && pending.cwd === workspace.cwd} disabled={pending !== null} onClick={() => change({ op: "show", cwd: workspace.cwd })}>
											Show
										</Button>
									}
								/>
							))}
						</IntegrationList>
					)}
				</Section>
			)}
			<TrustedProjects projects={trustedProjects} />
		</>
	);
}
