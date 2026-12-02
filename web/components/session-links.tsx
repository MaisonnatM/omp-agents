/** A session header's links: the session's main pull request, its Linear issue, and the playground a reply listed. */
import { IconLinear, IconPullRequest, IconWindowApp } from "central-icons";
import { useMemo } from "react";
import { pullRequestName, pullRequestUrl } from "../../src/shared/github";
import type { LinearIssue } from "../../src/shared/linear";
import type { SessionFacts, View } from "../../src/shared/sessions";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { itemsSelector, useLinkedIssues, usePaneSelect } from "../pane-store";
import { useRead } from "../reads";
import { findReviewPage, type ReviewPage } from "../review-pages";

/** The Linear issues the session behind `view` works on: the one its /ship run works on, those it saved through Linear, then those its prompts link. */
export function useSessionIssues(view: View, facts: Pick<SessionFacts, "ship" | "issues"> | null): string[] {
	const promptIssues = useLinkedIssues(view);
	const shipIssue = facts?.ship?.issue?.toUpperCase() ?? null;
	const savedIssues = facts?.issues;
	return useMemo(() => [...new Set([...(shipIssue ? [shipIssue] : []), ...(savedIssues ?? []), ...promptIssues])], [shipIssue, savedIssues, promptIssues]);
}

const PLAYGROUND = /playground/i;

/** The newest page a `review-pages` fence listed whose label or address names a playground. */
const playgroundOf = itemsSelector((items): ReviewPage | null => findReviewPage(items, page => PLAYGROUND.test(page.label) || PLAYGROUND.test(page.url)));

const LINK = { target: "_blank", rel: "noreferrer" } as const;

/** The session's own pull request, its first Linear issue, and its playground, each opening in the browser; nothing when it has none. */
export function SessionLinks({ view, facts }: { view: View; facts: SessionFacts | null }) {
	const pr = facts?.pullRequests[0] ?? null;
	const issue = useSessionIssues(view, facts)[0] ?? null;
	const playground = usePaneSelect(view, playgroundOf, (a, b) => a?.url === b?.url);
	if (!pr && !issue && !playground) return null;
	return (
		<div className="flex shrink-0 items-center gap-1">
			{pr && (
				<Tooltip content={`${pullRequestName(pr)} on GitHub`} side="bottom">
					<Button variant="ghost" size="compact" leadingIcon={IconPullRequest} className="tabular-nums" render={<a href={pullRequestUrl(pr)} {...LINK} />}>
						#{pr.number}
					</Button>
				</Tooltip>
			)}
			{issue && <IssueLink id={issue} />}
			{playground && (
				<Tooltip content={playground.url} side="bottom">
					<Button variant="ghost" size="compact" leadingIcon={IconWindowApp} render={<a href={playground.url} {...LINK} />}>
						Playground
					</Button>
				</Tooltip>
			)}
		</div>
	);
}

/** Issue `id`, linking to Linear once omp's Linear MCP server answered with its address, its title in the tooltip. */
function IssueLink({ id }: { id: string }) {
	const { data } = useRead<LinearIssue>(`/api/linear/issue?${new URLSearchParams({ id })}`);
	return (
		<Tooltip content={data?.title ?? id} side="bottom">
			<Button variant="ghost" size="compact" leadingIcon={IconLinear} render={<a href={data?.url} {...LINK} />}>
				{id}
			</Button>
		</Tooltip>
	);
}
