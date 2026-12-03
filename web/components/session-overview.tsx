/** The right sidebar's **Overview** tab: the session's background jobs, the view's subagents, then the files, images, and pages its agents changed, took, and opened. */
import { IconBulletList } from "central-icons";
import type { View } from "../../src/shared/sessions";
import { subagentTree } from "../overview-subagents-model";
import { DetailsEmpty } from "./details-sidebar-frame";
import { type ChangesSession, ChangesSections, useChanges } from "./overview-changes";
import { useJobs } from "../jobs-store";
import { JobsSection } from "./overview-jobs";
import { SubagentsSection } from "./overview-subagents";
import { LoadNote } from "./sheet-details";
import type { SubagentLinksValue } from "./subagent-links";

interface SessionOverviewProps {
	view: View;
	/** A turn that starts or ends reads the session's changes again. */
	working: boolean;
	/** The live session's subagents; `null` for a past session. */
	links: SubagentLinksValue | null;
	session: ChangesSession;
}

/** Each section shows as soon as it has something to list; before any has, the tab says it is reading, and once the server has sent the lists and none has, that there is nothing yet. */
export function SessionOverview({ view, working, links, session }: SessionOverviewProps) {
	const nodes = links ? subagentTree(links.agents, view.kind === "live" ? view.agentId : null) : [];
	const { changes, loaded } = useChanges(view, session);
	// The jobs are the main agent's, so a subagent's view leaves them out.
	const jobs = useJobs(view.kind === "live" && view.agentId === null ? view.instanceId : "");
	if (jobs.length === 0 && nodes.length === 0 && changes.files.length + changes.media.length + changes.sources.length === 0) {
		if (!loaded)
			return (
				<div className="px-4 py-3">
					<LoadNote loading="Reading what the session's agents touched…" error={null} />
				</div>
			);
		const description = links ? "The session's subagents, and the files, images, and pages its agents touch, show here." : "The files, images, and pages this session's agents touched show here.";
		return <DetailsEmpty icon={IconBulletList} title="Nothing yet" description={description} />;
	}
	return (
		<div className="flex flex-col gap-2 px-2 pb-4">
			{jobs.length > 0 && <JobsSection jobs={jobs} />}
			{links && nodes.length > 0 && <SubagentsSection links={links} nodes={nodes} arenas={session.facts?.arenas ?? []} />}
			<ChangesSections view={view} session={session} changes={changes} working={working} />
		</div>
	);
}
