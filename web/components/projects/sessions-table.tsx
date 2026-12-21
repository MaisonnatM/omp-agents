/** A project's sessions as a list, running first: each one's name, then its status, its branch, the Linear issues and pull requests it links, and its last log line's time; all but the Pilot offer **Make Pilot**. */
import { IconBranch, IconLinear, IconShip } from "central-icons";
import { type ReactNode, useMemo } from "react";
import type { PullRequest } from "../../../src/shared/github";
import type { Project } from "../../../src/shared/projects";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { PAGE_ICON } from "../../page-icons";
import { hashForPullRequests } from "../../routing";
import { Age } from "../age";
import type { Action } from "../../use-action";
import { EmptyNote, Panel, RowAction, sessionHref, StatusBadge } from "./parts";
import { useMakePilot } from "./pilot";
import type { ProjectSession } from "./project-work";

/** `machineName` names the paired machine the project is on, whose ended sessions `rows` leaves out. */
export function SessionsTable({ project, rows, archived, readOnly, machineName }: { project: Project; rows: ProjectSession[]; archived: boolean; readOnly: boolean; machineName?: string }) {
	const elsewhere = machineName === undefined ? 0 : project.sessionIds.length - rows.length;
	const makePilot = useMakePilot(project.id);
	const lastLogs = useMemo(() => {
		const last = new Map<string, string>();
		for (const entry of project.log) if (entry.sessionId) last.set(entry.sessionId, entry.at);
		return last;
	}, [project.log]);
	return (
		<Panel title="Sessions">
			{rows.length === 0 ? (
				<EmptyNote>{machineName !== undefined ? "No session of this project is running." : archived ? "No session joined this project." : "Start one with New session, or move one here from its menu in the sidebar."}</EmptyNote>
			) : (
				<ul aria-label="The project's sessions, running first" className="flex flex-col border-y border-border">
					{rows.map(row => (
						<SessionRow key={row.id} row={row} lastLog={lastLogs.get(row.id)} makePilot={readOnly || project.pilot?.sessionId === row.id ? null : makePilot} />
					))}
				</ul>
			)}
			{elsewhere > 0 && <EmptyNote>{`${elsewhere} ended ${elsewhere === 1 ? "session opens" : "sessions open"} only on ${machineName}.`}</EmptyNote>}
		</Panel>
	);
}

const CHIP = "inline-flex max-w-56 min-w-0 items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-xs text-muted-foreground [&>svg]:size-3 [&>svg]:shrink-0";

/** What a session worked on, as a chip with its service's icon; a pull request's opens its details on the Pull requests page. */
function Chip({ tooltip, icon, href, mono, children }: { tooltip: string; icon: ReactNode; href?: string; mono?: boolean; children: string }) {
	const text = <span className={cn("truncate", mono && "font-mono")}>{children}</span>;
	return (
		<Tooltip content={tooltip}>
			{href ? (
				<a href={href} className={cn(CHIP, "hover:text-foreground")}>
					{icon}
					{text}
				</a>
			) : (
				<span tabIndex={0} className={CHIP}>
					{icon}
					{text}
				</span>
			)}
		</Tooltip>
	);
}

function PullRequestChip({ pr }: { pr: PullRequest }) {
	const Icon = PAGE_ICON["pull-requests"];
	return (
		<Chip tooltip={`Pull request ${pr.owner}/${pr.repo}#${pr.number}`} icon={<Icon />} href={hashForPullRequests(pr)}>
			{`${pr.repo}#${pr.number}`}
		</Chip>
	);
}

/** A session of the project; `makePilot`, `null` on the Pilot or a project you cannot change, makes it the Pilot. */
function SessionRow({ row: { id, name, host, branch, issues, pullRequests }, lastLog, makePilot }: { row: ProjectSession; lastLog: string | undefined; makePilot: Action<[sessionId: string]> | null }) {
	return (
		<li className="group/item relative flex flex-col gap-1.5 border-b border-border/60 px-4 py-2.5 text-sm last:border-b-0 hover:bg-accent/50 has-[:focus-visible]:bg-accent/50">
				<div className="flex min-w-0 items-center gap-1">
					<Tooltip content={name}>
						<a {...activityControl("projects.session.open")} href={sessionHref(id, host)} className="min-w-0 flex-1 truncate after:absolute after:inset-0 hover:underline">
							{name}
						</a>
					</Tooltip>
					{makePilot && (
						<span className="relative z-1 flex">
							<RowAction
								control="projects.pilot.make"
								tooltip="Make this session the Pilot, which drives the plan to done on its own"
								label="Make Pilot"
								icon={IconShip}
								pending={makePilot.state.kind === "pending" && makePilot.state.args[0] === id}
								onClick={() => makePilot.run(id)}
							/>
						</span>
					)}
				</div>
				<div className="relative z-1 flex min-w-0 flex-wrap items-center gap-1.5">
					<StatusBadge tone={host ? "info" : null}>{host ? "Running" : "Ended"}</StatusBadge>
						{branch !== null && (
							<Chip tooltip={`Branch ${branch}`} icon={<IconBranch />} mono>
								{branch}
							</Chip>
						)}
						{issues.map(issue => (
							<Chip key={issue} tooltip={`Linear issue ${issue}`} icon={<IconLinear />}>
								{issue}
							</Chip>
						))}
						{pullRequests.map(pr => (
							<PullRequestChip key={`${pr.owner}/${pr.repo}#${pr.number}`} pr={pr} />
						))}
					{lastLog && (
						<time dateTime={lastLog} className="ml-auto text-xs whitespace-nowrap text-muted-foreground tabular-nums">
							<Age at={Date.parse(lastLog)} compact exact className="tabular-nums" /> ago
						</time>
					)}
				</div>
		</li>
	);
}
