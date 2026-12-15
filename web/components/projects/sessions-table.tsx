/** A project's sessions in a table, running first, each with its status, its branch, the Linear issues and pull requests it links, its last log line's time, and, but on the Pilot, **Make Pilot**. */
import { IconBranch, IconLinear, IconShip } from "central-icons";
import { type ReactNode, useMemo } from "react";
import type { PullRequest } from "../../../src/shared/github";
import type { Project } from "../../../src/shared/projects";
import { hashForSession } from "../../../src/shared/sessions";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { PAGE_ICON } from "../../page-icons";
import { hashForPullRequests } from "../../routing";
import { Age } from "../age";
import type { Action } from "../../use-action";
import { Card, EmptyNote, RowAction, StatusBadge } from "./parts";
import { useMakePilot } from "./pilot";
import type { ProjectSession } from "./project-work";

const HEAD = "h-9 font-medium whitespace-nowrap";

export function SessionsTable({ project, rows, archived, readOnly }: { project: Project; rows: ProjectSession[]; archived: boolean; readOnly: boolean }) {
	const makePilot = useMakePilot(project.id);
	const lastLogs = useMemo(() => {
		const last = new Map<string, string>();
		for (const entry of project.log) if (entry.sessionId) last.set(entry.sessionId, entry.at);
		return last;
	}, [project.log]);
	return (
		<Card title="Sessions">
			{rows.length === 0 ? (
				<EmptyNote>{archived ? "No session joined this project." : "Start one with New conversation, or move one here from its menu in the sidebar."}</EmptyNote>
			) : (
				<div className="@container">
					<table className="w-full table-fixed text-sm">
						<caption className="sr-only">The project's sessions, running first</caption>
						<thead>
							<tr className="border-b border-border text-left text-xs text-muted-foreground">
								<th scope="col" className={cn(HEAD, "px-4")}>
									Session
								</th>
								<th scope="col" className={cn(HEAD, "w-24 px-3")}>
									Status
								</th>
								<th scope="col" className={cn(HEAD, "w-40 px-3 @max-lg:hidden")}>
									Work
								</th>
								<th scope="col" className={cn(HEAD, "w-24 px-4 text-right")}>
									Last update
								</th>
							</tr>
						</thead>
						<tbody>
							{rows.map(row => (
								<SessionRow key={row.id} row={row} lastLog={lastLogs.get(row.id)} makePilot={readOnly || project.pilot?.sessionId === row.id ? null : makePilot} />
							))}
						</tbody>
					</table>
				</div>
			)}
		</Card>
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
		<tr className="group/item relative h-10 border-b border-border/60 last:border-b-0 hover:bg-accent/50 has-[:focus-visible]:bg-accent/50">
			<td className="px-4">
				<div className="flex min-w-0 items-center gap-1">
					<Tooltip content={name}>
						<a {...activityControl("projects.session.open")} href={hashForSession(id)} className="min-w-0 flex-1 truncate after:absolute after:inset-0 hover:underline">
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
			</td>
			<td className="px-3">
				<StatusBadge tone={host ? "info" : null}>{host ? "Running" : "Ended"}</StatusBadge>
			</td>
			<td className="px-3 py-1.5 @max-lg:hidden">
				{branch === null && issues.length === 0 && pullRequests.length === 0 ? (
					<span className="text-xs text-muted-foreground">—</span>
				) : (
					<div className="relative z-1 flex flex-wrap gap-1">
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
					</div>
				)}
			</td>
			<td className="px-4 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">
				{lastLog ? (
					<time dateTime={lastLog}>
						<Age at={Date.parse(lastLog)} compact exact className="tabular-nums" /> ago
					</time>
				) : (
					"—"
				)}
			</td>
		</tr>
	);
}
