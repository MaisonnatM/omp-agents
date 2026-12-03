/**
 * Summary's **Merge checklist**: how many gates are left before merge, the verdict line, and one row per gate, a failing
 * one open on its actions, a passing one folded to a muted line. The header's **Merge** stays the one merge control.
 */
import { IconChevronDownSmall } from "central-icons";
import { type ReactNode, useState } from "react";
import { type PullRequest, type PullRequestChanges, type PullRequestDetail, pullRequestUrl, type StackedPullRequest } from "../../../../src/shared/github";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { GATE_LABELS, type Gate, type GateKind, gatesOf, isBroken, stackBelow, verdictOf } from "../../../pull-request-gates";
import { withReviewer } from "../../../pull-requests-model";
import { useRead } from "../../../reads";
import type { QuickActionsProps } from "../../quick-actions";
import { META_ROW, META_ROW_LABEL, OutLink } from "../../sheet-details";
import { Avatar } from "../avatars";
import { ADD_BUTTON, AddField, type PullRequestOptionsRead, ReviewersField, type SavePullRequest, type SendPullRequest } from "../pr-fields";
import { ApproveButton, ReadyForReviewButton, ResolveConflictsButton, UpdateBranchButtons, useApprove } from "./actions";
import { Checks } from "./checks";
import { pullRequestFilesRead } from "./code";
import { ThreadCard } from "./comments";
import { SummarySection } from "./section";
import { useViewedFiles, type ViewedFiles } from "./viewed-files";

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
}

type GateOf<K extends GateKind> = Extract<Gate, { kind: K }>;

/** The files most a gate lists before it says how many more. */
const LISTED_FILES = 8;

/** What a reviewer did, as their row says it; who they are is their login, beside it. */
const STANCE: Record<PullRequestDetail["reviewers"][number]["state"], string> = {
	approved: "approved",
	"changes-requested": "requested changes",
	commented: "commented",
	requested: "review requested",
};

function ReviewsPanel({ gate, detail, options, save, send }: { gate: GateOf<"reviews"> } & Pick<MergeChecklistProps, "detail" | "options" | "save" | "send">) {
	const { approvable, approve } = useApprove(detail, send);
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
			<div className="-ml-1.5 flex flex-wrap items-center gap-2">
				<ReviewersField pr={detail} options={options} onChange={(change, reviewers) => save(change, { reviewers })} className={ADD_BUTTON}>
					<AddField name="Request review" />
				</ReviewersField>
				{!gate.passed && approvable && <ApproveButton approve={approve} />}
			</div>
		</div>
	);
}

function ChecksPanel({ gate, quick }: { gate: GateOf<"checks">; quick: QuickActionsProps }) {
	return (
		<div className="space-y-2">
			<Checks summary={gate.checks} />
			{gate.checks.attention.length > 0 && quick.actions.includes("fix-ci") && (
				<Button size="xs" variant="outline" disabled={quick.pending !== null} onClick={() => quick.onRun("fix-ci")}>
					Fix CI
				</Button>
			)}
		</div>
	);
}

function ConversationsPanel({ gate, detail, save, send }: { gate: GateOf<"conversations"> } & Pick<MergeChecklistProps, "detail" | "save" | "send">) {
	return (
		<div className="space-y-3">
			{gate.open.map(thread => (
				<div key={thread.id} className="space-y-1">
					{gate.waitingOnYou.has(thread.id) && <p className="text-xs font-medium text-warning-foreground">Waiting on you</p>}
					<ThreadCard thread={thread} detail={detail} save={save} send={send} />
				</div>
			))}
			{!gate.exact && (
				<p className="text-xs text-muted-foreground">
					GitHub listed too few threads to tell how many are open. <OutLink href={pullRequestUrl(detail)}>See them on GitHub</OutLink>
				</p>
			)}
		</div>
	);
}

function FilesPanel({ gate, viewedFiles, saveError, onRetry }: { gate: GateOf<"files">; viewedFiles: ViewedFiles; saveError: string | null; onRetry: () => void }) {
	if (gate.read === "error") {
		return (
			<div className="space-y-2">
				<p role="alert" className="text-xs text-destructive-foreground">Could not read the files: {gate.error}</p>
				<Button size="xs" variant="outline" onClick={onRetry}>
					Try again
				</Button>
			</div>
		);
	}
	return (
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
			{saveError && <p role="alert" className="text-xs text-destructive-foreground">GitHub did not take the mark: {saveError}</p>}
		</div>
	);
}

export function MergeChecklist({ pr, detail, stack, options, save, send, quick, version }: MergeChecklistProps) {
	const [retry, setRetry] = useState(0);
	const read = pullRequestFilesRead(pr, detail, version, null, retry);
	const list = useRead<PullRequestChanges>(read.url, read.version);
	const files = list.data?.files;
	const { viewedFiles, saveError } = useViewedFiles(pr, files);
	const gates = gatesOf(detail, {
		below: stackBelow(detail, stack),
		files: files ? { files: files.map(file => ({ path: file.path, viewed: viewedFiles.isViewed(file.path) })) } : { error: list.error },
	});
	const { left, line } = verdictOf(gates);
	// A gate opened or folded by hand keeps that state until it passes or fails anew.
	const [toggled, setToggled] = useState<Partial<Record<GateKind, { open: boolean; passed: boolean }>>>({});

	/** The gate's actions, or `null` when it has none, which leaves its row unable to open. */
	const panelOf = (gate: Gate): ReactNode => {
		switch (gate.kind) {
			case "draft":
				return gate.passed ? null : <ReadyForReviewButton save={save} />;
			case "reviews":
				return <ReviewsPanel gate={gate} detail={detail} options={options} save={save} send={send} />;
			case "checks":
				return gate.checks.state === "none" ? null : <ChecksPanel gate={gate} quick={quick} />;
			case "conversations":
				return gate.passed ? null : <ConversationsPanel gate={gate} detail={detail} save={save} send={send} />;
			case "branch":
				return gate.conflicts ? <ResolveConflictsButton quick={quick} /> : gate.behind ? <UpdateBranchButtons send={send} /> : null;
			case "files":
				return gate.passed || gate.read === "reading" ? null : <FilesPanel gate={gate} viewedFiles={viewedFiles} saveError={saveError} onRetry={() => setRetry(retry + 1)} />;
			default: {
				const unhandled: never = gate;
				return unhandled;
			}
		}
	};

	return (
		<SummarySection title="Merge checklist" actions={<span className="shrink-0 text-xs text-muted-foreground tabular-nums">{left === 0 ? "Nothing left" : `${left} left before merge`}</span>}>
			<p className="text-sm text-pretty">{line}</p>
			<ul className="mt-2">
				{gates.map(gate => {
					const own = toggled[gate.kind];
					const panel = panelOf(gate);
					const open = panel !== null && (own && own.passed === gate.passed ? own.open : !gate.passed);
					return (
						<li key={gate.kind}>
							<Collapsible open={open} onOpenChange={next => setToggled({ ...toggled, [gate.kind]: { open: next, passed: gate.passed } })}>
								<CollapsibleTrigger
									disabled={panel === null}
									className={cn(META_ROW, "w-full rounded-md text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:hover:bg-transparent")}
								>
									<span className={cn(META_ROW_LABEL, gate.passed ? "text-muted-foreground" : "font-medium text-foreground")}>{GATE_LABELS[gate.kind]}</span>
									<span className="flex min-w-0 items-center gap-2">
										<span className={cn("min-w-0 flex-1 truncate", isBroken(gate) ? "text-destructive-foreground" : gate.passed ? "text-muted-foreground" : "text-foreground")}>{gate.summary}</span>
										{panel !== null && <IconChevronDownSmall aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground/60 transition-transform motion-reduce:transition-none", !open && "-rotate-90")} />}
									</span>
								</CollapsibleTrigger>
								<CollapsibleContent keepMounted className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 ease-out data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">
									<div className={cn(META_ROW, "items-start pt-1 pb-3")}>
										<div className="col-start-2 min-w-0">{panel}</div>
									</div>
								</CollapsibleContent>
							</Collapsible>
						</li>
					);
				})}
			</ul>
		</SummarySection>
	);
}
