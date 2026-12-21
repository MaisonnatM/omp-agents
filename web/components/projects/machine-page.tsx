/** A paired machine's project, read from that machine: its plan, whose steps you edit while the machine is online, and, read-only, its goal, running sessions, decisions, and activity. */
import { IconFlag1 } from "central-icons";
import { useMemo } from "react";
import { errorText } from "../../../src/json";
import type { RosterHost } from "../../../src/shared/sessions";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { machineProjectsStore, machinesStore, writeMachineProject } from "../../reads";
import { PolledContent, PolledPageFrame } from "../list-page";
import { toasts } from "../toaster";
import { ProjectDetail } from "./detail";
import type { OnProjectChange, ProjectSessions } from "./parts";

export function MachineProjectPage({ machineId, projectId, remoteHosts }: { machineId: string; projectId: string; remoteHosts: readonly RosterHost[] }) {
	const poll = machineProjectsStore.usePolling(machineId);
	const machines = machinesStore.use().read?.data;
	const machine = machines?.find(({ id }) => id === machineId);
	const machineName = machine?.name ?? machineId;
	const online = machine?.state.kind === "online";
	const sessions = useMemo((): ProjectSessions => ({ hosts: remoteHosts.filter(host => host.machine?.id === machineId), past: [], machineName }), [remoteHosts, machineId, machineName]);
	const project = poll.read?.data.projects.find(({ id }) => id === projectId);
	const onPlanChange: OnProjectChange = change => {
		writeMachineProject(machineId, change).catch((err: unknown) => toasts({ title: `Could not change the plan on ${machineName}`, description: errorText(err) }));
	};
	return (
		<PolledPageFrame title={machineName} meta={!machines ? "Project" : online ? "Only the plan is editable" : "Read-only while offline"} poll={poll} onRefresh={() => void machineProjectsStore.refresh(machineId)}>
			<div className="mx-auto w-full max-w-3xl">
				{(!poll.read || poll.error) && (
					<div className="px-4 pt-4">
						<PolledContent noun={`the projects on ${machineName}`} loading={`Loading the project from ${machineName}…`} poll={poll}>
							{() => null}
						</PolledContent>
					</div>
				)}
				{project ? (
					<ProjectDetail key={project.id} project={project} workspaces={[]} machine={{ sessions, online, onPlanChange }} />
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
