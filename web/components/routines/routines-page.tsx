/** The Routines page, every Workspace's routines or one's: a sidebar of them on the left, and on the right the open routine, a routine's editor, new or saved, or a missing-routine notice. */
import { IconChevronLeftSmall } from "central-icons";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import type { Routine, RoutineSpec } from "../../../src/routines";
import type { Workspace } from "../../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { draftOf, newDraft, type RoutineDraft } from "../../routines-model";
import { hashForRoutines, type RoutineRoute } from "../../routing";
import { useStoredState } from "../../stored-state";
import { useAction } from "../../use-action";
import { useMinute } from "../../use-minute";
import { useDashboardActions } from "../dashboard-context";
import { Separator, useDragSeparator } from "../drag-separator";
import { PageFrame } from "../list-page";
import { RoutineEditor } from "./routine-editor";
import { RoutineDetail } from "./routine-detail";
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

const DEFAULT_WIDTH = 288;
const MIN_LIST = 240;
const MAX_LIST = 560;
/** Narrowest the open routine gets beside the sidebar: a narrower page takes the width from the sidebar. */
const MIN_DETAIL = 400;
const clampWidth = (width: number, size: number): number => Math.round(Math.max(MIN_LIST, Math.min(MAX_LIST, size - MIN_DETAIL, width)));

export function RoutinesPage(props: RoutinesPageProps) {
	const { filter, route, routines, held } = props;
	const [width, setWidth] = useStoredState("omp-agents.routines-list-width", raw => {
		const stored = Number(raw);
		return stored >= MIN_LIST && stored <= MAX_LIST ? stored : DEFAULT_WIDTH;
	});
	const events = useDragSeparator({
		value: width,
		onValue: setWidth,
		axis: "vertical",
		keyStep: 16,
		shiftSteps: 4,
		min: MIN_LIST,
		max: MAX_LIST,
		reset: DEFAULT_WIDTH,
		size: element => (element.parentElement as HTMLElement).clientWidth,
		clamp: (next, element) => clampWidth(next, (element.parentElement as HTMLElement).clientWidth),
		read: (event, start) => clampWidth(start.value + event.clientX - start.coordinate, start.size),
	});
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
	// The bare page opens the routine opened last, else the first one listed; a narrow screen keeps the list, which fills it.
	const [lastOpen, setLastOpen] = useStoredState("omp-agents.routines-last-open", raw => raw);
	useEffect(() => {
		if (named !== null) setLastOpen(named);
	}, [named, setLastOpen]);
	const first = route.kind === "list" ? (here.find(({ id }) => id === lastOpen) ?? here[0]) : undefined;
	useEffect(() => {
		if (first && matchMedia("(min-width: 768px)").matches) location.replace(hashForRoutines(filter, { kind: "open", id: first.id }));
	}, [first, filter]);
	if (target) return null;
	const listing = route.kind === "list";
	// The editor and the missing-routine notice have a header of their own, which is a phone's only bar.
	const framed = route.kind !== "open" || !here.some(({ id }) => id === route.id);
	// `100%` resolves against the page's width where the variable is used, so a stored width never squeezes the open routine, nor a narrow page the list's own bar.
	const style = { "--routines-list": `clamp(${MIN_LIST}px, calc(100% - ${MIN_DETAIL}px), ${width}px)` } as CSSProperties;
	return (
		<div style={style} className="relative flex h-full min-h-0 flex-1">
			{/* On a narrow screen the sidebar fills the page until a routine opens, which then fills it with a way back. */}
			<RoutinesSidebar filter={filter} workspaces={workspaces} routines={here} held={held} openId={named} className={cn("w-full shrink-0 md:w-(--routines-list)", !listing && "max-md:hidden")} />
			<Separator
				{...events}
				axis="vertical"
				label="Resize the routines list"
				min={MIN_LIST}
				max={MAX_LIST}
				now={width}
				style={{ left: "var(--routines-list)" }}
				className="inset-y-0 hidden w-3 -translate-x-1/2 cursor-col-resize select-none md:flex"
			/>
			<div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", listing && "max-md:hidden")}>
				{!listing && (
					<a
						href={hashForRoutines(filter)}
						className={cn(
							"flex items-center gap-1 border-b border-border px-3 py-2 text-sm text-muted-foreground hover:text-foreground md:hidden handheld:min-h-(--page-header-height) handheld:pl-[calc(0.75rem+var(--sidebar-toggle-clearance))] handheld:text-base",
							framed && "handheld:hidden",
						)}
					>
						<IconChevronLeftSmall className="size-4" />
						Routines
					</a>
				)}
				<OpenPane {...props} workspaces={workspaces} here={here} />
			</div>
		</div>
	);
}
