/** The Routines page, every Workspace's routines or one's: a sidebar of them on the left, and on the right the open routine, a routine's editor, new or saved, or a missing-routine notice. */
import { IconChevronLeftSmall } from "central-icons";
import { type ReactNode, useEffect, useState } from "react";
import type { Routine, RoutineSpec } from "../../../src/routines";
import type { Workspace } from "../../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { draftOf, newDraft, type RoutineDraft } from "../../routines-model";
import { hashForRoutines, type RoutineRoute } from "../../routing";
import { useAction } from "../../use-action";
import { useMinute } from "../../use-minute";
import { useDashboardActions } from "../dashboard-context";
import { PageFrame } from "../list-page";
import { RoutineEditor } from "./routine-editor";
import { RoutineDetail } from "./routine-row";
import { RoutinesSidebar } from "./routines-sidebar";

/** The editor of a routine, new or saved; the routine opens on the Routines page once the server has saved it, and a refused save says why. */
function RoutineEditorPage({
	filter,
	workspaces,
	initial,
	isNew,
	connected,
}: {
	filter: string | null;
	workspaces: Workspace[];
	initial: RoutineDraft;
	isNew: boolean;
	connected: boolean;
}) {
	const { request } = useDashboardActions();
	const save = useAction(async (spec: RoutineSpec) => {
		await request({ t: "routine", change: { op: "save", routine: spec } });
		location.hash = hashForRoutines(filter, { kind: "open", id: spec.id });
	}, "Could not save the routine");
	return (
		<RoutineEditor
			initial={initial}
			workspaces={workspaces}
			isNew={isNew}
			connected={connected}
			saving={save.pending}
			onCancel={() => (location.hash = hashForRoutines(filter, isNew ? { kind: "list" } : { kind: "open", id: initial.id }))}
			onSave={spec => save.run(spec)}
		/>
	);
}

/** A new routine's editor, in Workspace `newIn` until its editor picks another, its id minted as it opens. */
function NewRoutine({ filter, newIn, workspaces, connected }: { filter: string | null; newIn: string; workspaces: Workspace[]; connected: boolean }) {
	const [initial] = useState(() => newDraft(crypto.randomUUID(), newIn));
	return <RoutineEditorPage filter={filter} workspaces={workspaces} initial={initial} isNew connected={connected} />;
}

/** In place of a routine that does not exist, deleted or never made, with the way back to the routines. */
function MissingRoutine({ filter }: { filter: string | null }) {
	return (
		<PageFrame title="No such routine" meta="Routines">
			<div className="m-auto flex max-w-sm flex-col items-center gap-3 px-6 py-10 text-center text-sm text-pretty text-muted-foreground">
				<p>No routine has this address. It may have been deleted.</p>
				<Button variant="ghost" size="compact" render={<a href={hashForRoutines(filter)} />}>Back to routines</Button>
			</div>
		</PageFrame>
	);
}

interface RoutinesPageProps {
	/** The Workspace whose routines the page lists, `null` for every Workspace's. */
	filter: string | null;
	/** The Workspace a new routine starts in: the filter's, else the sidebar's. */
	newIn: string;
	/** The Workspaces the filter and a routine's editor offer. */
	workspaces: Workspace[];
	route: RoutineRoute;
	/** Every routine; the page lists the filter's. */
	routines: Routine[];
	/** Why the queued runs wait to start, such as memory pressure; `null` when none waits. */
	held: string | null;
	connected: boolean;
}

/** The right pane's content for `route`. */
function OpenPane({ filter, newIn, workspaces, route, here, held, connected }: RoutinesPageProps & { here: Routine[] }): ReactNode {
	const now = useMinute();
	switch (route.kind) {
		case "list":
			return (
				<p className="m-auto max-w-xs px-6 py-10 text-center text-sm text-pretty text-muted-foreground">
					{here.length > 0 ? "Pick a routine on the left to see its runs, its task, and its schedule." : filter === null ? "New makes your first routine." : "New makes this Workspace's first routine."}
				</p>
			);
		case "open": {
			const routine = here.find(({ id }) => id === route.id);
			if (!routine) return <MissingRoutine filter={filter} />;
			return (
				<div className="relative min-h-0 flex-1 overflow-y-auto">
					<RoutineDetail key={routine.id} routine={routine} held={held} filter={filter} connected={connected} now={now} />
				</div>
			);
		}
		case "new":
			return <NewRoutine filter={filter} newIn={newIn} workspaces={workspaces} connected={connected} />;
		case "edit": {
			const routine = here.find(({ id }) => id === route.id);
			if (!routine) return <MissingRoutine filter={filter} />;
			return <RoutineEditorPage key={routine.id} filter={filter} workspaces={workspaces} initial={draftOf(routine)} isNew={false} connected={connected} />;
		}
	}
}

export function RoutinesPage(props: RoutinesPageProps) {
	const { filter, route, routines, held } = props;
	// The listed Workspaces, and those a routine runs in once no longer listed, so the filter and the editor offer them too.
	const workspaces = [
		...props.workspaces,
		...[...new Set(routines.map(({ workspace }) => workspace))].filter(cwd => !props.workspaces.some(listed => listed.cwd === cwd)).map(cwd => ({ cwd, cwdDisplay: cwd })),
	];
	const here = filter === null ? routines : routines.filter(routine => routine.workspace === filter);
	const named = route.kind === "open" || route.kind === "edit" ? route.id : null;
	// A routine outside the filter's Workspace opens with every Workspace's routines listed.
	const target = named !== null && !here.some(({ id }) => id === named) && routines.some(({ id }) => id === named) ? hashForRoutines(null, route) : null;
	useEffect(() => {
		if (target) location.replace(target);
	}, [target]);
	if (target) return null;
	const listing = route.kind === "list";
	return (
		<div className="flex h-full min-h-0 flex-1">
			{/* On a narrow screen the sidebar fills the page until a routine opens, which then fills it with a way back. */}
			<RoutinesSidebar filter={filter} workspaces={workspaces} routines={here} held={held} openId={named} className={cn("w-full shrink-0 md:w-72", !listing && "max-md:hidden")} />
			<div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", listing && "max-md:hidden")}>
				{!listing && (
					<a href={hashForRoutines(filter)} className="flex items-center gap-1 border-b border-border px-3 py-2 text-sm text-muted-foreground hover:text-foreground md:hidden">
						<IconChevronLeftSmall className="size-4" />
						Routines
					</a>
				)}
				<OpenPane {...props} workspaces={workspaces} here={here} />
			</div>
		</div>
	);
}
