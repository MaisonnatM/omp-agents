/** `PullRequestDetailContent`: a pull request's header and Summary, Timeline, Code, and Review draft tabs. */
import { IconClipboard, IconDifferenceModified, IconFileText, IconHistory } from "central-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { type PullRequestChange, type PullRequestDetail, type PullRequestSummary, type StackedPullRequest, prKey, samePullRequest } from "../../../../src/shared/github";
import { reviewDraftOf } from "../../../../src/shared/review-drafts";
import { SegmentedTab, SegmentedTabPanel, SegmentedTabs, SegmentedTabsList } from "../../segmented-tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../../activity";
import { commentCount } from "../../../pull-requests-model";
import { type PullRequestActionId, pullRequestActions } from "../../../../src/pull-request-actions";
import { actionFacts } from "../../../../src/shared/moves";
import { useEditableRead } from "../../../editable-read";
import { type RebaseHooks, rebasePullRequest } from "../../../pull-request-rebases";
import { pullRequestsStore, useRead, writePullRequest } from "../../../reads";
import type { MenuRebase } from "../pr-menu";
import { Avatar, STATE_ICON } from "../avatars";
import type { QuickActionsProps } from "../../quick-actions";
import { useDashboardStatus } from "../../dashboard-context";
import { FindBar } from "../../find-bar";
import { ERROR_TEXT } from "../../form-dialog";
import { usePullRequestOptions } from "../pr-fields";
import { LoadNote } from "../../sheet-details";
import { Timeline } from "../pr-timeline";
import { ChecksSummary } from "./checks";
import { Code } from "./code";
import { DetailHeader } from "./header";
import { ReviewDraftPanel } from "./review-draft";
import { DetailsScrollerContext } from "./section";
import { Summary } from "./summary";
import { PullRequestComposer } from "./composer";
import { useCondensedHeader } from "./use-condensed-header";
import { type DetailContentProps, type Placement, type PullRequestDetailTab } from "./detail-props";

export type { DetailContentProps, Placement, PullRequestDetailTab };

/**
 * The labels and their counts outgrow the sidebar's default width, with or without the checks beside them, so
 * below 30rem the tabs show their icons alone, which the tooltip and screen readers still name.
 */
const TAB_CLASS = "@min-[30rem]/pr:[&>svg]:hidden @max-[30rem]/pr:px-1.5";
const LABEL_CLASS = "@max-[30rem]/pr:sr-only";

/**
 * A pull request read from GitHub: a header that names it, its branches and size, with the Next move's button and a menu
 * of the other actions; then Summary, Timeline, and Code tabs, and a Review draft tab while a Review session's
 * draft of it is kept, with the checks at a glance on the tab bar.
 */
export function PullRequestDetailContent({ pr, listed, pending, onRun, sessions, onOpen, session = [], placement, version, tab: picked, onTab, path = null, onPick, cwd, findable = false }: DetailContentProps) {
	const { pullRequestsScope: scope, reviewDrafts } = useDashboardStatus();
	const query = new URLSearchParams({ owner: pr.owner, repo: pr.repo, number: String(pr.number) });
	// The list's state of it joins `version`, so a change made from its row, or one the list reads from GitHub, reads the details again.
	const { data: detail, error, saveError, edit, write, reload } = useEditableRead<PullRequestDetail>(`/api/pull-request?${query}`, `${String(version)}:${listed?.state ?? "unlisted"}`);
	const stackRead = useRead<StackedPullRequest[]>(`/api/pull-request/stack?${query}`, version);
	const stack = stackRead.data ?? [];
	// Until the stack is read, its members would flash in the list of the others.
	const others = stackRead.data || stackRead.error ? session.filter(other => !samePullRequest(other, pr) && !stack.some(member => samePullRequest(member, other))) : [];
	const put = (change: PullRequestChange): Promise<PullRequestDetail> => writePullRequest(scope, pr, change);
	const save = (change: PullRequestChange, shown: Partial<PullRequestDetail>): void => {
		if (detail) edit(shown, () => put(change));
	};
	const send = async (change: PullRequestChange): Promise<void> => {
		await write(() => put(change));
	};
	const headingRef = useRef<HTMLHeadingElement>(null);
	const draft = reviewDraftOf(reviewDrafts, pr);
	// A discarded draft takes its tab with it.
	const tab = picked === "review" && !draft ? "summary" : picked;
	useEffect(() => {
		// The sidebar's details must leave the cursor in the pane's composer.
		if (placement === "page") headingRef.current?.focus({ preventScroll: true });
	}, [placement]);
	const facts = listed && actionFacts(listed, detail);
	const quick: QuickActionsProps = { actions: facts ? pullRequestActions(facts) : [], pending, onRun: (action: PullRequestActionId) => facts && onRun(facts, action) };
	const rebaseHooks: RebaseHooks = { resolve: ({ pr: rebased }) => onRun(rebased, "resolve-conflicts"), refresh: () => { void pullRequestsStore.refresh(scope, { fresh: true }); reload(); } };
	const rebase: MenuRebase | null = facts && cwd !== null ? { facts, run: () => rebasePullRequest({ pr: facts, cwd }, rebaseHooks) } : null;
	const page = placement === "page";
	const options = usePullRequestOptions(pr);
	const comments = detail ? commentCount(detail) : 0;
	const openDraft = draft && !draft.posted ? draft : undefined;
	const pendingFindings = openDraft?.findings.filter(finding => finding.state === "pending").length ?? 0;
	const [root, setRoot] = useState<HTMLDivElement | null>(null);
	const findRoot = useRef<HTMLDivElement | null>(null);
	const keepRoot = useCallback((element: HTMLDivElement | null) => {
		findRoot.current = element;
		setRoot(element);
	}, []);
	const foldRef = useRef<HTMLDivElement>(null);
	const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
	const condensed = useCondensedHeader(scroller, root, foldRef, tab);
	return (
		<SegmentedTabs ref={keepRoot} value={tab} onValueChange={value => onTab(value as PullRequestDetailTab)} className={cn("@container/pr relative flex min-h-0 flex-1 flex-col", page && "h-full")}>
			<div className={cn("shrink-0 bg-background", !page && "pt-2")}>
				<DetailHeader pr={pr} detail={detail} stack={stack} others={others} sessions={sessions} onOpen={onOpen} onPick={onPick} quick={quick} rebase={rebase} ask={facts ? { pr: facts, cwd } : null} onSave={save} send={send} onMergeQueued={reload} placement={placement} headingRef={headingRef} cwd={cwd} condensed={condensed} foldRef={foldRef} />
				<nav aria-label="Pull request tabs" className="flex min-w-0 flex-wrap items-center gap-2 border-t border-border/60 px-4 py-2">
					<SegmentedTabsList aria-label="Pull request details">
						{([
							{ value: "summary", label: "Summary", Icon: IconFileText, name: "Summary", control: "pr-details.tab.summary" as const },
							{ value: "timeline", label: "Timeline", Icon: IconHistory, name: `Timeline, ${comments} comments`, control: "pr-details.tab.timeline" as const },
							{ value: "code", label: "Code", Icon: IconDifferenceModified, name: "Code", control: "pr-details.tab.code" as const },
							...(draft ? [{ value: "review", label: "Review draft", Icon: IconClipboard, name: `Review draft, ${pendingFindings} pending findings${draft.posted ? ", posted" : ""}`, control: "pr-details.tab.review" as const }] : []),
						]).map(({ value, label, Icon, name, control }) => (
							<Tooltip key={value} content={name} side="bottom">
								<SegmentedTab {...activityControl(control)} value={value} className={TAB_CLASS} aria-label={name}>
									<Icon aria-hidden className="size-3.5" />
									<span className={LABEL_CLASS}>{label}</span>
								</SegmentedTab>
							</Tooltip>
						))}
					</SegmentedTabsList>
					{detail && <ChecksSummary checks={detail.checkRuns} />}
					{findable && <FindBar root={findRoot} enabled label="Find in pull request" className="static ml-auto w-96 max-w-full" />}
				</nav>
			</div>
			<SegmentedTabPanel
				value={tab}
				render={!detail ? (
					<div className={cn("space-y-4 py-4", page ? "px-6" : "px-4")}>
						{listed && <ListedSummary listed={listed} />}
						<LoadNote loading="Asking GitHub for the pull request…" error={error && `Cannot load the pull request: ${error}`} />
					</div>
				) : tab === "code" ? (
					<div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !page && "pt-3")}>
						<Code key={prKey(pr)} pr={pr} detail={detail} placement={placement} path={path} version={version} />
					</div>
				) : (
					<div ref={setScroller} className="min-h-0 flex-1 overflow-y-auto">
						<DetailsScrollerContext.Provider value={scroller}>
							<div className={cn(tab !== "summary" && "space-y-6 px-4 py-4")}>
								{saveError && (
									<p role="alert" className={cn(ERROR_TEXT, tab === "summary" && "px-4 pt-3")}>
										GitHub did not take the change: {saveError}
									</p>
								)}
								{tab === "summary" ? (
									<Summary detail={detail} options={options} save={save} send={send} />
								) : tab === "timeline" ? (
									<Timeline detail={detail} placement={placement} />
								) : (
									draft && <ReviewDraftPanel draft={draft} headOid={detail.headOid} />
								)}
							</div>
						</DetailsScrollerContext.Provider>
					</div>
				)}
			/>
			{page && detail && (
				<div className="absolute right-4 bottom-3 z-20">
					<PullRequestComposer key={prKey(pr)} detail={detail} openDraft={openDraft} send={send} onDraftPosted={reload} />
				</div>
			)}
		</SegmentedTabs>
	);
}

/** What the pull request list already holds of it: its title, state, author, and size, while GitHub answers for the details. */
function ListedSummary({ listed }: { listed: PullRequestSummary }) {
	const [StateIcon, tone, stateLabel] = STATE_ICON[listed.state];
	return (
		<div className="space-y-2">
			<p className="text-base font-semibold">{listed.title}</p>
			<div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
				<StateIcon aria-label={stateLabel} className={cn("size-3.5 shrink-0", tone)} />
				<span className="flex min-w-0 items-center gap-1.5">
					<Avatar person={listed.author} label={`Opened by ${listed.author.login}`} />
					<span className="truncate text-foreground">{listed.author.login}</span>
				</span>
				<span className="ml-auto shrink-0 font-mono">
					<span className="text-emerald-700 dark:text-emerald-400">+{listed.additions.toLocaleString()}</span>{" "}
					<span className="text-destructive-foreground">−{listed.deletions.toLocaleString()}</span>
				</span>
			</div>
		</div>
	);
}
