/** The Board's page of running sessions, with its empty state, and the card that opens one. */
import { IconExclamationCircle } from "central-icons";
import type { ComponentType, ReactNode } from "react";
import type { ControlId } from "../../src/shared/activity";
import type { RosterHost } from "../../src/shared/sessions";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { modeOf } from "../labels";
import { useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { Callout } from "./integrations/integration-row";
import { PageFrame } from "./list-page";
import { HostStatus, RowLine, RowTooltip, useHostFacts } from "./session-row";

export interface RunningSessionsProps {
	/** Every running session, of every Workspace. */
	hosts: RosterHost[];
	/** The page reaches the server; until it first does, it knows no session. */
	connected: boolean;
	/** Why the server could not read the session registry, `null` when it could. */
	rosterError: string | null;
}

interface RunningSessionsPageProps {
	title: string;
	/** What the header says under the title, after "Not connected · " until the page reaches the server. */
	meta: string;
	connected: boolean;
	rosterError: string | null;
	/** The page's icon, which its empty state shows. */
	icon: ComponentType;
	/** What the empty page says once connected, `null` when there is something to show; until connected it says it is loading. */
	empty: { title: string; description: string } | null;
	/** Classes for the column that holds the cards. */
	className?: string;
	children: ReactNode;
}

/** A page of running sessions: its header, then the registry's error and `children`, else its empty state while there is nothing to show. */
export function RunningSessionsPage({ title, meta, connected, rosterError, icon: Icon, empty, className, children }: RunningSessionsPageProps) {
	const error = rosterError && (
		<Callout tone="warning" icon={IconExclamationCircle}>
			Registry error: {rosterError}
		</Callout>
	);
	return (
		<PageFrame title={title} meta={connected ? meta : `Not connected · ${meta}`}>
			{empty ? (
				<Empty className="mx-auto max-w-lg px-6 py-16">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<Icon />
						</EmptyMedia>
						<EmptyTitle>{connected ? empty.title : "Loading"}</EmptyTitle>
						<EmptyDescription>{connected ? empty.description : "Reading your running sessions."}</EmptyDescription>
					</EmptyHeader>
					{error}
				</Empty>
			) : (
				<div className={cn("flex flex-col gap-3 p-6 max-phone:p-3", className)}>
					{error}
					{children}
				</div>
			)}
		</PageFrame>
	);
}

interface SessionCardButtonProps {
	host: RosterHost;
	control: ControlId;
	/** The muted facts after its label, `null` for none. */
	facts: { text: string } | null;
	/** Before what ends its line. */
	badge?: ReactNode;
	/** What ends its line, such as an age. */
	end: ReactNode;
	className?: string;
	/** What shows under its line. */
	children: ReactNode;
}

/** A session's card: its row's line, then `children`; a click opens the session as its sidebar row does, and hovering shows its tooltip. */
export function SessionCardButton({ host, control, facts, badge, end, className, children }: SessionCardButtonProps) {
	const { open } = useDashboardActions();
	const { view, label, status, details } = useHostFacts(host);
	const ending = useDashboardStatus().ending.has(host.instanceId);
	return (
		<RowTooltip details={details} split={false} side="bottom">
			<button
				{...activityControl(control)}
				type="button"
				onClick={event => open(view, modeOf(event))}
				className={cn("group flex w-full min-w-0 flex-col rounded-lg border border-border bg-card text-left text-sm transition-colors hover:bg-hover/50", className)}
			>
				{/* A working session has no dot until it ends, and a card, unlike a list's row, has no titles beside it to line up with. */}
				<RowLine dot={status === "working" && !ending ? undefined : <HostStatus host={host} status={status} />} label={label} facts={facts} badge={badge} end={end} />
				{children}
			</button>
		</RowTooltip>
	);
}
