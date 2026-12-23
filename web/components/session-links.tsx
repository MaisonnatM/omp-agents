/** A session header's links: the session's main pull request, its Linear issue, and the playground it serves or a reply listed. */
import { IconLinear, IconPullRequest, IconWindowApp } from "central-icons";
import { useMemo } from "react";
import { pullRequestName, pullRequestUrl } from "../../src/shared/github";
import type { LinearIssue } from "../../src/shared/linear";
import type { SessionFacts, View } from "../../src/shared/sessions";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { itemsSelector, useLinkedIssues, usePaneSelect } from "../pane-store";
import { activityControl } from "../activity";
import { playgroundStore, useRead, writeStartPlayground } from "../reads";
import { findReviewPage, type ReviewPage } from "../review-pages";
import { useAction } from "../use-action";
import { toasts } from "./toaster";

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
export function SessionLinks({ view, sessionId, facts }: { view: View; sessionId: string | null; facts: SessionFacts | null }) {
	const pr = facts?.pullRequests[0] ?? null;
	const issue = useSessionIssues(view, facts)[0] ?? null;
	const playground = usePaneSelect(view, playgroundOf, (a, b) => a?.url === b?.url);
	return (
		<div className="flex shrink-0 items-center gap-1 empty:hidden">
			{pr && (
				<Tooltip content={`${pullRequestName(pr)} on GitHub`} side="bottom">
					<Button variant="ghost" size="compact" leadingIcon={IconPullRequest} className="tabular-nums" render={<a href={pullRequestUrl(pr)} {...LINK} />}>
						#{pr.number}
					</Button>
				</Tooltip>
			)}
			{issue && <IssueLink id={issue} />}
			{sessionId !== null && <PlaygroundLink sessionId={sessionId} listed={playground?.url ?? null} />}
		</div>
	);
}

/** The playground at `listed`, else the one the session serves; when its server stopped, a click starts it again, then opens the page. */
export function PlaygroundLink({ sessionId, listed }: { sessionId: string; listed: string | null }) {
	const scope = new URLSearchParams({ session: sessionId, ...(listed !== null && { url: listed }) }).toString();
	const playground = playgroundStore.usePolling(scope).read?.data ?? null;
	const start = useAction(async (url: string) => {
		await writeStartPlayground(sessionId, url);
		void playgroundStore.refresh(scope);
		window.open(url, "_blank", "noopener,noreferrer");
		// A browser may block a page opened several seconds after the click.
		toasts({ title: "Started the playground", description: "If its page did not open, click Playground again." });
	}, "Cannot start the playground");
	const url = playground?.url ?? listed;
	if (url === null) return null;
	if (start.pending || (playground && !playground.running && playground.restartable)) {
		return (
			<Tooltip content={start.pending ? "Starting its server…" : "Its server is stopped. Click to start it and open the page."} side="bottom">
				<Button {...activityControl("header.playground-start")} variant="ghost" size="compact" leadingIcon={IconWindowApp} loading={start.pending} onClick={() => start.run(url)}>
					Playground
				</Button>
			</Tooltip>
		);
	}
	return (
		<Tooltip content={playground && !playground.running ? `${url} (its server is stopped)` : url} side="bottom">
			<Button variant="ghost" size="compact" leadingIcon={IconWindowApp} render={<a href={url} {...LINK} />}>
				Playground
			</Button>
		</Tooltip>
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
