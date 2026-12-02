import { IconArrowRotateClockwise, IconBook, IconBubbleQuestion, IconChainLink1, IconCheckmark1, IconCrossMedium, IconDotGrid1x3Horizontal, IconDraft, IconGroup1, IconMerged, IconPullRequest, IconPullRequestClosedSimple, IconSquareBehindSquare1, IconZap } from "central-icons";
import { askPrompt, explainPrompt } from "../../../src/pull-request-actions";
import { type PullRequest, type PullRequestDetail, type PullRequestSummary, prKey, pullRequestUrl, type SettableState } from "../../../src/shared/github";
import type { QueuedMerge } from "../../../src/shared/merge-queue";
import { MERGE_METHOD_LABELS, type MergeMethod } from "../../../src/shared/source-control";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuLinkItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSubmenu, MenuSubmenuContent, MenuSubmenuTrigger, MenuSwitchItem } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { appendToComposer, NEW_DRAFT_KEY } from "../../composer-drafts";
import { rebaseApplies } from "../../../src/shared/rebase-order";
import { useRebaseState } from "../../pull-request-rebases";
import { QUICK_ACTIONS } from "../../quick-actions";
import { useAction } from "../../use-action";
import { useCopy } from "../../use-copy";
import { useInlineConfirm } from "../../use-inline-confirm";
import { OrgIcon } from "../org-icon";
import { Spinner } from "../spinner";
import type { QuickActionsProps } from "../quick-actions";
import { useDashboardActions } from "../dashboard-context";
import { PersonPicture } from "./avatars";
import { REBASE_WORDS } from "./busy";
import { type PullRequestOptionsRead, type ReviewerChange, requestedLogins, reviewerChoices } from "./pr-fields";
import { useMergeWhenApproved } from "./use-merge-controller";

export interface HeaderMergeMenu {
	allowed: MergeMethod[];
	method: MergeMethod | null;
	onPick: (method: MergeMethod) => void;
	queued: QueuedMerge | undefined;
	onCancel: () => void;
}

/** **Rebase on** its base, offered when {@link rebaseApplies} to `facts`, the pull request as its quick actions see it. */
export interface MenuRebase {
	facts: PullRequestSummary;
	run: () => void;
}

/** The **Reviewers** submenu's pull request, the people its repository offers, and how a pick asks one for a review or withdraws it. */
export interface MenuReviewers {
	pr: Pick<PullRequestSummary, "author" | "reviewers">;
	options: PullRequestOptionsRead;
	onChange: (change: ReviewerChange) => void;
}

/** **Explain this PR** and **Ask a question**: a new session in `cwd`, the pull request's checkout when one is known, whose draft names `pr`. */
export interface MenuAsk {
	pr: PullRequestSummary;
	cwd: string | null;
}

export interface PullRequestMenuItemsProps {
	pr: PullRequest;
	state: PullRequestDetail["state"] | null;
	quick: QuickActionsProps;
	onState: (to: SettableState) => void;
	/** **Approve**, offered only where the viewer may approve. */
	onApprove?: () => void;
	merge?: HeaderMergeMenu;
	rebase?: MenuRebase | null;
	reviewers?: MenuReviewers;
	ask?: MenuAsk | null;
	pending?: boolean;
}

interface PullRequestMenuProps extends PullRequestMenuItemsProps {
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	label: string;
}

export function PullRequestMenu({ open, onOpenChange, label, ...items }: PullRequestMenuProps) {
	return (
		<DropdownMenu open={open} onOpenChange={onOpenChange}>
			<Tooltip content={label}>
				<DropdownMenuTrigger render={<Button variant="ghost-muted" size="icon-xs" aria-label={label} loading={items.quick.pending !== null || !!items.pending} />}><IconDotGrid1x3Horizontal /></DropdownMenuTrigger>
			</Tooltip>
			<DropdownMenuContent align="end" className="min-w-56">
				<PullRequestMenuItems {...items} />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** The **Reviewers** submenu: the people a review can be asked of, read when it first opens, each a pick that asks them or withdraws the request. */
function ReviewersSubmenu({ pr, options, onChange }: MenuReviewers) {
	const people = reviewerChoices(pr, options);
	const requested = requestedLogins(pr.reviewers);
	return (
		<MenuSubmenu onOpenChange={next => { if (next) options.open(); }}>
			<MenuSubmenuTrigger><IconGroup1 />Reviewers</MenuSubmenuTrigger>
			<MenuSubmenuContent>
				{people === null && <MenuItem disabled className={cn(options.error && "text-red-600 dark:text-red-400")}>{options.error ?? "Loading reviewers…"}</MenuItem>}
				{people?.length === 0 && <MenuItem disabled>No one to ask</MenuItem>}
				{people?.map(person => {
					const on = requested.includes(person.login);
					return (
						<MenuItem key={person.login} closeOnSelect={false} onClick={() => onChange({ field: "reviewer", login: person.login, on: !on })}>
							<PersonPicture person={person} />
							<span className="truncate">{person.name ?? person.login}</span>
							{person.name && <span className="flex-1 truncate text-muted-foreground">{person.login}</span>}
							{on && <span className="sr-only">, review requested</span>}
							<IconCheckmark1 className={cn("ml-auto", on ? "opacity-100" : "opacity-0")} />
						</MenuItem>
					);
				})}
			</MenuSubmenuContent>
		</MenuSubmenu>
	);
}

/** The pull request's actions, as its `⋯` menu and its row's right-click menu both list them. */
export function PullRequestMenuItems({ pr, state, quick, onState, onApprove, merge, rebase, reviewers, ask, pending = false }: PullRequestMenuItemsProps) {
	const { openNewSession } = useDashboardActions();
	const draft = (on: MenuAsk, prompt: string): void => {
		appendToComposer(NEW_DRAFT_KEY, prompt);
		openNewSession(on.cwd ?? undefined);
	};
	const confirm = useInlineConfirm(prKey(pr));
	const rebasing = useRebaseState(pr);
	const offersRebase = !!rebase && rebaseApplies(rebase.facts);
	const { copy } = useCopy();
	const clipboard = useAction(async (value: string) => { await copy(value); }, "Could not copy");
	const changesState = state === "open" || state === "draft";
	const endAction = state === "closed" ? "reopen" : "close";
	const confirmLabel = endAction === "close" ? "Confirm close?" : "Confirm reopen?";
	const endLabel = confirm.isArmed(endAction) ? confirmLabel : state === "closed" ? "Reopen pull request" : "Close pull request";
	return (
		<>
			{quick.actions.map(id => <MenuItem key={id} title={QUICK_ACTIONS[id].description} disabled={quick.pending !== null} onClick={() => quick.onRun(id)}><IconZap />{QUICK_ACTIONS[id].label}</MenuItem>)}
			{offersRebase && (
				<MenuItem title="Rebase the branch on its base, run the repository's pre-push checks, and push it with --force-with-lease" disabled={rebasing !== null} onClick={rebase.run}>
					{rebasing ? <Spinner /> : <IconArrowRotateClockwise />}
					{rebasing ? REBASE_WORDS[rebasing].label : `Rebase on ${rebase.facts.base}`}
				</MenuItem>
			)}
			{ask && <>
				<MenuItem title="Start a session that walks through its purpose, changes, and risks, without changing code" onClick={() => draft(ask, explainPrompt(ask.pr))}><IconBook />Explain this PR</MenuItem>
				<MenuItem title="Start a session about it, with your question still to type" onClick={() => draft(ask, askPrompt(ask.pr))}><IconBubbleQuestion />Ask a question</MenuItem>
			</>}
			{(quick.actions.length > 0 || offersRebase || !!ask) && <MenuSeparator />}
			{changesState && merge && merge.allowed.length > 1 && <>
				<MenuRadioGroup aria-label="Merge method" value={merge.method ?? ""} onValueChange={value => { const method = merge.allowed.find(candidate => candidate === value); if (method) merge.onPick(method); }}>
					{merge.allowed.map(method => <MenuRadioItem key={method} value={method} disabled={pending || !!merge.queued} closeOnSelect><IconMerged />{MERGE_METHOD_LABELS[method]}</MenuRadioItem>)}
				</MenuRadioGroup>
				<MenuSeparator />
			</>}
			{onApprove && <MenuItem disabled={pending} onClick={onApprove}><IconCheckmark1 />Approve</MenuItem>}
			{changesState && <MenuItem disabled={pending} onClick={() => onState(state === "draft" ? "open" : "draft")}>
				{state === "draft" ? <IconPullRequest /> : <IconDraft />}{state === "draft" ? "Ready for review" : "Convert to draft"}
			</MenuItem>}
			{changesState && reviewers && <ReviewersSubmenu {...reviewers} />}
			{changesState && <MergeWhenApprovedSwitch pr={pr} />}
			{merge?.queued && (!merge.queued.whenApproved || merge.queued.state.kind === "failed") && <MenuItem disabled={pending} onClick={merge.onCancel}><IconCrossMedium />{merge.queued.state.kind === "failed" ? "Dismiss stopped merge" : "Cancel merge when ready"}</MenuItem>}
			{(changesState || merge?.queued) && <MenuSeparator />}
			<MenuLinkItem href={pullRequestUrl(pr)} target="_blank" rel="noreferrer"><OrgIcon org="github" className="size-4" />Open on GitHub</MenuLinkItem>
			<MenuItem onClick={() => clipboard.run(pullRequestUrl(pr))}><IconChainLink1 />Copy link</MenuItem>
			<MenuItem onClick={() => clipboard.run(`#${pr.number}`)}><IconSquareBehindSquare1 />Copy PR number</MenuItem>
			{state && state !== "merged" && <>
				<MenuSeparator />
				<MenuItem variant={state === "closed" ? "default" : "destructive"} disabled={pending} closeOnSelect={confirm.isArmed(endAction)} aria-label={endLabel} {...confirm.props(endAction, () => onState(state === "closed" ? "open" : "closed"))}>
					{state === "closed" ? <IconPullRequest /> : <IconPullRequestClosedSimple />}{endLabel}
				</MenuItem>
			</>}
		</>
	);
}

/** **Merge when approved**: the dashboard merges the pull request once it is approved and its checks pass. */
function MergeWhenApprovedSwitch({ pr }: { pr: PullRequest }) {
	const whenApproved = useMergeWhenApproved(pr);
	return (
		<MenuSwitchItem
			{...activityControl("pull-requests.merge-when-approved")}
			checked={whenApproved.on}
			disabled={whenApproved.pending || whenApproved.blocked}
			onCheckedChange={whenApproved.toggle}
			title={whenApproved.blocked ? "A merge is already queued for this pull request" : "Merge it once it is approved and its checks pass"}
		>
			Merge when approved
		</MenuSwitchItem>
	);
}
