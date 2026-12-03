/**
 * Summary's **Merge checklist**: how many gates are left before merge, the verdict line, and one row per gate, a failing
 * one open on its actions, a passing one folded to a muted line; **Merge** at its foot waits for every gate.
 */
import { IconChevronDownSmall, IconMerged } from "central-icons";
import { type ReactNode, useState } from "react";
import type { PullRequest, PullRequestChanges, PullRequestDetail, StackedPullRequest } from "../../../../src/shared/github";
import { canApprove } from "../../../../src/shared/review-drafts";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { GATE_LABELS, type Gate, type GateKind, gatesOf, isBroken, stackBelow, verdictOf } from "../../../pull-request-gates";
import { presentChecks } from "../../../pull-request-checks";
import { withReviewer } from "../../../pull-requests-model";
import { useRead } from "../../../reads";
import { useAction } from "../../../use-action";
import type { QuickActionsProps } from "../../quick-actions";
import { Avatar } from "../avatars";
import { MergePopover } from "../merge-popover";
import { type PullRequestOptionsRead, ReviewersField, type SavePullRequest, type SendPullRequest } from "../pr-fields";
import { Checks } from "./checks";
import { pullRequestFilesRead } from "./code";
import { ThreadCard } from "./comments";
import { useViewedFiles } from "./viewed-files";

export interface MergeChecklistProps {
	pr: PullRequest;
	detail: PullRequestDetail;
	stack: StackedPullRequest[];
	options: PullRequestOptionsRead;
	save: SavePullRequest;
	send: SendPullRequest;
	quick: QuickActionsProps;
	/** The details' version, which the files read shares with the header's and the Code tab's. */
	version: unknown;
	/** The server took the merge. */
	onMergeQueued: () => void;
}

/** The files most a gate lists before it says how many more. */
const LISTED_FILES = 8;

const NO_COLLAPSE = (): void => {};

/** What a reviewer did, as their row says it; who they are is their login, beside it. */
const STANCE: Record<PullRequestDetail["reviewers"][number]["state"], string> = {
	approved: "approved",
	"changes-requested": "requested changes",
	commented: "commented",
	requested: "review requested",
};

export function MergeChecklist({ pr, detail, stack, options, save, send, quick, version, onMergeQueued }: MergeChecklistProps) {
	const read = pullRequestFilesRead(pr, detail, version);
	const files = useRead<PullRequestChanges>(read.url, read.version).data?.files;
	const { viewedFiles, saveError: viewedError } = useViewedFiles(pr, files, NO_COLLAPSE);
	const gates = gatesOf(detail, { below: stackBelow(detail, stack), files: files?.map(file => ({ path: file.path, viewed: viewedFiles.isViewed(file.path) })) });
	const { left, line } = verdictOf(gates);
	// A gate opened or folded by hand keeps that state until it passes or fails anew.
	const [toggled, setToggled] = useState<Partial<Record<GateKind, { open: boolean; passed: boolean }>>>({});
	const [merging, setMerging] = useState(false);
	const update = useAction(async (method: "merge" | "rebase") => { await send({ field: "update", method }); }, "Could not update the branch");
	const approve = useAction(() => send({ field: "review", verdict: "approve", body: "" }), "GitHub did not take the approval");
	const failing = gates.filter(gate => !gate.passed).map(gate => GATE_LABELS[gate.kind]);

	const actions = (gate: Gate): ReactNode => {
		switch (gate.kind) {
			case "draft":
				return gate.passed ? null : (
					<Button size="xs" variant="outline" onClick={() => save({ field: "state", state: "open" }, { state: "open" })}>
						Ready for review
					</Button>
				);
			case "reviews":
				return (
					<div className="space-y-2">
						{gate.reviewers.length > 0 && (
							<ul className="space-y-1.5">
								{gate.reviewers.map(reviewer => (
									<li key={reviewer.login} className="flex items-center gap-2 text-xs">
										<Avatar person={reviewer} label={reviewer.login} className="ring-0" />
										<span className="min-w-0 truncate">{reviewer.login}</span>
										<span className={cn(reviewer.state === "changes-requested" ? "text-destructive-foreground" : "text-muted-foreground")}>{STANCE[reviewer.state]}</span>
										{(reviewer.state === "changes-requested" || reviewer.state === "commented") && (
											<Button
												size="xs"
												variant="ghost-muted"
												className="ml-auto"
												onClick={() => save({ field: "reviewer", login: reviewer.login, on: true }, { reviewers: withReviewer(detail.reviewers, reviewer.login, true, reviewer.avatarUrl) })}
											>
												Re-request
											</Button>
										)}
									</li>
								))}
							</ul>
						)}
						<div className="flex flex-wrap gap-2">
							<ReviewersField pr={detail} options={options} onChange={(change, reviewers) => save(change, { reviewers })} className="h-6 rounded-md border border-input px-2 text-xs font-medium hover:bg-accent">
								Request review
							</ReviewersField>
							{!gate.passed && canApprove(detail) && !detail.viewerApproved && (
								<Button size="xs" variant="outline" disabled={approve.pending} onClick={() => approve.run()}>
									Approve
								</Button>
							)}
						</div>
					</div>
				);
			case "checks":
				return gate.total === 0 ? null : (
					<div className="space-y-2">
						<Checks summary={presentChecks(detail.checkRuns)} />
						{gate.failing.length > 0 && quick.actions.includes("fix-ci") && (
							<Button size="xs" variant="outline" disabled={quick.pending !== null} onClick={() => quick.onRun("fix-ci")}>
								Fix CI
							</Button>
						)}
					</div>
				);
			case "conversations":
				return gate.open.length === 0 ? (
					gate.passed ? null : <p className="text-xs text-muted-foreground">GitHub listed too few threads to tell; open the pull request on GitHub to see the rest.</p>
				) : (
					<div className="space-y-3">
						{gate.open.map(thread => (
							<div key={thread.id} className="space-y-1">
								{gate.waitingOnYou.has(thread.id) && <p className="text-xs font-medium text-warning-foreground">Waiting on you</p>}
								<ThreadCard thread={thread} detail={detail} save={save} send={send} />
							</div>
						))}
					</div>
				);
			case "branch":
				return gate.conflicts ? (
					<Button size="xs" variant="outline" disabled={quick.pending !== null || !quick.actions.includes("resolve-conflicts")} onClick={() => quick.onRun("resolve-conflicts")}>
						Resolve conflicts
					</Button>
				) : gate.behindBy > 0 || detail.mergeState === "behind" ? (
					<div className="flex flex-wrap gap-2">
						<Button size="xs" variant="outline" disabled={update.pending} onClick={() => update.run("merge")}>
							Update branch
						</Button>
						<Button size="xs" variant="outline" disabled={update.pending} onClick={() => update.run("rebase")}>
							Update with rebase
						</Button>
					</div>
				) : null;
			case "files":
				return gate.unviewed.length === 0 ? null : (
					<div className="space-y-1.5">
						<ul className="space-y-1">
							{gate.unviewed.slice(0, LISTED_FILES).map(file => (
								<li key={file.path} className="flex items-center gap-2 text-xs">
									<span className="min-w-0 flex-1 truncate font-mono">{file.path}</span>
									<Button size="xs" variant="ghost-muted" onClick={() => viewedFiles.mark(file.path, true)}>
										Mark viewed
									</Button>
								</li>
							))}
						</ul>
						{gate.unviewed.length > LISTED_FILES && <p className="text-xs text-muted-foreground">{gate.unviewed.length - LISTED_FILES} more in the Code tab</p>}
						{viewedError && <p role="alert" className="text-xs text-destructive-foreground">GitHub did not take the mark: {viewedError}</p>}
					</div>
				);
			default: {
				const unhandled: never = gate;
				return unhandled;
			}
		}
	};

	return (
		<section aria-label="Merge checklist" className="border-b border-border/60 px-4 pt-3 pb-3">
			<div className="flex items-baseline gap-2">
				<h3 className="text-sm font-medium">Merge checklist</h3>
				<span className="text-xs text-muted-foreground tabular-nums">{left === 0 ? "Nothing left" : `${left} left before merge`}</span>
			</div>
			<p className="mt-1 text-sm text-pretty">{line}</p>
			<ul className="mt-2">
				{gates.map(gate => {
					const own = toggled[gate.kind];
					const open = own && own.passed === gate.passed ? own.open : !gate.passed;
					const panel = actions(gate);
					return (
						<li key={gate.kind}>
							<Collapsible open={open && panel !== null} onOpenChange={next => setToggled({ ...toggled, [gate.kind]: { open: next, passed: gate.passed } })}>
								<CollapsibleTrigger
									disabled={panel === null}
									className="flex w-full items-center gap-2 rounded-md py-1.5 text-left text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:hover:bg-transparent"
								>
									<IconChevronDownSmall aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground/60 transition-transform motion-reduce:transition-none", (!open || panel === null) && "-rotate-90", panel === null && "invisible")} />
									<span className={cn("w-32 shrink-0", gate.passed ? "text-muted-foreground" : "font-medium text-foreground")}>{GATE_LABELS[gate.kind]}</span>
									<span className={cn("min-w-0 truncate", isBroken(gate) ? "text-destructive-foreground" : gate.passed ? "text-muted-foreground" : "text-foreground")}>{gate.summary}</span>
								</CollapsibleTrigger>
								<CollapsibleContent className="pt-1 pb-3 pl-[1.375rem]">{panel}</CollapsibleContent>
							</Collapsible>
						</li>
					);
				})}
			</ul>
			<div className="mt-2 flex justify-end">
				{left > 0 ? (
					<Tooltip content={`${left} left: ${failing.join(", ")}`}>
						<span className="inline-flex">
							<Button size="xs" variant="primary" leadingIcon={IconMerged} disabled>
								Merge
							</Button>
						</span>
					</Tooltip>
				) : (
					<MergePopover pr={pr} target={detail} onQueued={onMergeQueued} open={merging} onOpenChange={setMerging}>
						{({ queued, pending }) => (
							<Button size="xs" variant="primary" leadingIcon={IconMerged} loading={pending} disabled={!!queued}>
								{pending ? "Merging…" : queued ? "Merge queued" : "Merge"}
							</Button>
						)}
					</MergePopover>
				)}
			</div>
		</section>
	);
}
