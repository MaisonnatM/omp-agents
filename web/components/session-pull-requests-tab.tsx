import { IconCircleX, IconEyeOpen, IconMerged, IconPullRequest, IconExclamationTriangle, IconUserRemove } from "central-icons";
import { useState } from "react";
import type { LinkedPullRequest, PullRequest, PullRequestSummary } from "../../src/shared/github";
import type { RosterHost } from "../../src/shared/sessions";
import type { IconComponent } from "@/lib/icon-context";
import { cn } from "@/lib/utils";
import { listedPullRequest } from "../pull-requests-model";
import { pullRequestsStore } from "../reads";
import { useDashboardStatus } from "./dashboard-context";
import { DetailsEmpty } from "./details-sidebar-frame";
import type { PullRequestDetailTab } from "./pull-requests/pr-details";
import { PullRequestDetails } from "./pull-requests/pr-page";

/** A pull request's state that needs a look, in order of urgency: its icon, tone, and name; a state that needs none, such as open with checks passing, has no mark. */
function stateOf(pr: PullRequestSummary): [IconComponent, string, string] | null {
	if (pr.state === "merged") return [IconMerged, "text-muted-foreground", "Merged"];
	if (pr.checks === "failing") return [IconCircleX, "text-destructive-foreground", "Checks fail"];
	if (pr.review === "changes-requested") return [IconUserRemove, "text-destructive-foreground", "Changes requested"];
	if (pr.conflicts) return [IconExclamationTriangle, "text-warning-foreground", "Has conflicts"];
	if (pr.review === "review-required") return [IconEyeOpen, "text-muted-foreground", "Waiting on a review"];
	return null;
}

/**
 * The state of the session's first pull request, as the pull request list last read it, for the **PRs** tab's chip and
 * + menu row: merged, failing checks, changes requested, conflicts, or waiting on a review; nothing for one the list
 * does not hold or whose state needs no look.
 */
export function PullRequestStateMark({ pr }: { pr: PullRequest }) {
	const { pullRequestsScope } = useDashboardStatus();
	const { read } = pullRequestsStore.use(pullRequestsScope);
	const listed = read && listedPullRequest(read.data, pr);
	const state = listed && stateOf(listed.pr);
	if (!state) return null;
	const [Icon, tone, label] = state;
	return <Icon role="img" aria-label={label} className={cn("size-3.5 shrink-0", tone)} />;
}

interface PullRequestsTabProps {
	/** What the session and its subagents submitted or worked on, the session's own first. */
	pullRequests: LinkedPullRequest[];
	hosts: RosterHost[];
	/** A change reads the shown pull request from GitHub again. */
	version?: unknown;
	/** The `instanceId` of the live session the sidebar belongs to, `null` for a past one. */
	current: string | null;
}

/**
 * The session's pull requests in the right sidebar: one's details as the Pull requests page shows them, the first until another
 * is picked from its stack or from the session's other pull requests in the header's stack menu. Callers key it by session, so a
 * pick lasts only while the sidebar shows that session.
 */
export function SessionPullRequestsTab({ pullRequests, hosts, version, current }: PullRequestsTabProps) {
	const [picked, setPicked] = useState<PullRequest | null>(null);
	const [tab, setTab] = useState<PullRequestDetailTab>("summary");
	const shown = picked ?? pullRequests[0];
	if (!shown) return <DetailsEmpty icon={IconPullRequest} title="No pull request yet" description="Pull requests this session opens or works on show here." />;
	const pick = (pr: PullRequest): void => {
		setPicked(pr);
		setTab("summary");
	};
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<PullRequestDetails hosts={hosts} target={shown} placement="sidebar" version={version} tab={tab} onTab={setTab} onPick={pick} session={pullRequests} current={current} />
		</div>
	);
}
