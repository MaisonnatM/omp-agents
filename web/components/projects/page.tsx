/**
 * An open project's address: it opens the project's conversation, its Pilot else its first session, with the **Project**
 * tab in the right sidebar; with no session yet, it opens the New session dialog in the project beside that tab. With no
 * project, it offers to make one. A paired machine's project shows read-only in {@link MachineProjectPage}.
 */
import { IconFlag1, IconPlusSmall } from "central-icons";
import { useEffect, useRef } from "react";
import type { ProjectList } from "../../../src/shared/projects";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { activityControl } from "../../activity";
import { revealDetailsTab } from "../../details-tabs";
import { viewForSession } from "../../routing";
import { useDashboardActions, useDashboardStatus } from "../dashboard-context";
import type { CoreData } from "../module-views";
import { TAB_KEY } from "../session-details";
import { MachineProjectPage } from "./machine-page";
import type { ProjectsRoute } from "./module";
import { createProject } from "./new-project";

interface ProjectsPageProps {
	route: ProjectsRoute;
	core: CoreData;
	state: ProjectList | null;
	disabled: boolean;
}

export function ProjectsPage(props: ProjectsPageProps) {
	const { open, machine } = props.route;
	if (open !== null && machine !== undefined) return <MachineProjectPage machineId={machine} projectId={open} remoteHosts={props.core.remoteHosts} />;
	return <OwnProjectPage {...props} />;
}

function OwnProjectPage({ route, core, state, disabled }: ProjectsPageProps) {
	const { open, openNewSession, changeModule } = useDashboardActions();
	const { workspace } = useDashboardStatus().scope;
	const project = state?.projects.find(each => each.id === route.open);
	const conversation = project && (project.pilot?.sessionId ?? project.sessionIds[0]);
	const projectId = project?.id;
	const loaded = state !== null;
	// The hosts only place the conversation's pane, so a host that comes or goes opens nothing again.
	const hosts = useRef(core.sessions.hosts);
	hosts.current = core.sessions.hosts;
	useEffect(() => {
		if (conversation) {
			revealDetailsTab(TAB_KEY, "project", "overview");
			open(viewForSession(conversation, hosts.current), "replace");
		} else if (projectId) openNewSession({ projectId });
	}, [conversation, projectId, open, openNewSession]);
	if (!loaded || conversation) return null;
	return (
		<Empty className="m-auto max-w-md px-6 py-16">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<IconFlag1 />
				</EmptyMedia>
				<EmptyTitle>{project ? project.name : route.open === null ? "Projects" : "No such project"}</EmptyTitle>
				<EmptyDescription>
					{project ? "Its first session becomes the project's conversation." : "A project gathers the sessions of one effort; open one from the sidebar, where its conversation opens with the project beside it."}
				</EmptyDescription>
			</EmptyHeader>
			{project ? (
				<Button {...activityControl("projects.session.new")} size="compact" leadingIcon={IconPlusSmall} disabled={disabled} onClick={() => openNewSession({ projectId: project.id })}>
					New session
				</Button>
			) : (
				<Button {...activityControl("projects.new")} size="compact" leadingIcon={IconPlusSmall} disabled={disabled} onClick={() => createProject(changeModule, workspace)}>
					New project
				</Button>
			)}
		</Empty>
	);
}
