/** A paired machine's project, read from that machine and shown read-only: its goal, plan, running sessions, decisions, and activity. */
import { IconFlag1 } from "central-icons";
import { useMemo } from "react";
import type { RosterHost } from "../../../src/shared/sessions";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { machineProjectsStore, machinesStore } from "../../reads";
import { PolledContent, PolledPageFrame } from "../list-page";
import { ProjectDetail } from "./detail";
import type { ProjectSessions } from "./parts";

export function MachineProjectPage({ machineId, projectId, remoteHosts }: { machineId: string; projectId: string; remoteHosts: readonly RosterHost[] }) {
	const poll = machineProjectsStore.usePolling(machineId);
	const machineName = machinesStore.use().read?.data.find(({ id }) => id === machineId)?.name ?? machineId;
	const sessions = useMemo((): ProjectSessions => ({ hosts: remoteHosts.filter(host => host.machine?.id === machineId), past: [], machineName }), [remoteHosts, machineId, machineName]);
	const project = poll.read?.data.projects.find(({ id }) => id === projectId);
	return (
		<PolledPageFrame title={machineName} meta="Project, read-only here" poll={poll} onRefresh={() => void machineProjectsStore.refresh(machineId)}>
			<div className="mx-auto w-full max-w-3xl">
				{(!poll.read || poll.error) && (
					<div className="px-4 pt-4">
						<PolledContent noun={`the projects on ${machineName}`} loading={`Loading the project from ${machineName}…`} poll={poll}>
							{() => null}
						</PolledContent>
					</div>
				)}
				{project ? (
					<ProjectDetail key={project.id} project={project} workspaces={[]} machineSessions={sessions} />
				) : (
					poll.read && (
						<Empty className="px-6 py-16">
							<EmptyHeader>
								<EmptyMedia variant="icon">
									<IconFlag1 />
								</EmptyMedia>
								<EmptyTitle>No such project</EmptyTitle>
								<EmptyDescription>{`${machineName} does not list this project any more.`}</EmptyDescription>
							</EmptyHeader>
						</Empty>
					)
				)}
			</div>
		</PolledPageFrame>
	);
}
