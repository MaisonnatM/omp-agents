/**
 * The pull request actions the details' header and Summary's **Merge checklist** both offer, so each looks and works
 * the same in both: **Approve**, **Ready for review**, **Resolve conflicts**, and the branch updates.
 */
import { IconCheckmark1, IconExclamationTriangle, IconPullRequest } from "central-icons";
import type { PullRequestDetail, UpdateMethod } from "../../../../src/shared/github";
import { canApprove } from "../../../../src/shared/review-drafts";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { type Action, useAction } from "../../../use-action";
import type { QuickActionsProps } from "../../quick-actions";
import type { SavePullRequest, SendPullRequest } from "../pr-fields";

/** An action's label, which a narrow header hides behind its icon and tooltip. */
export const ACTION_LABEL = "@max-[30rem]/pr-header:hidden";
export const ACTION_BUTTON = "shrink-0 font-medium @max-[30rem]/pr-header:gap-0 @max-[30rem]/pr-header:px-1.5";

/** Your approval of `detail`, posted with no summary, and whether you can give it: not on your own, nor twice. */
export function useApprove(detail: PullRequestDetail | null, send: SendPullRequest): { approvable: boolean; approve: Action<[]> } {
	const approve = useAction(() => send({ field: "review", verdict: "approve", body: "" }), "GitHub did not take the approval");
	return { approvable: !!detail && canApprove(detail) && !detail.viewerApproved, approve };
}

export function ApproveButton({ approve }: { approve: Action<[]> }) {
	return (
		<Tooltip content="Approve">
			<Button size="xs" variant="outline" className={ACTION_BUTTON} leadingIcon={IconCheckmark1} aria-label="Approve" loading={approve.pending} onClick={() => approve.run()}>
				<span className={ACTION_LABEL}>Approve</span>
			</Button>
		</Tooltip>
	);
}

export function ReadyForReviewButton({ save }: { save: SavePullRequest }) {
	return (
		<Tooltip content="Ready for review">
			<Button size="xs" variant="primary" className={ACTION_BUTTON} leadingIcon={IconPullRequest} aria-label="Ready for review" onClick={() => save({ field: "state", state: "open" }, { state: "open" })}>
				<span className={ACTION_LABEL}>Ready for review</span>
			</Button>
		</Tooltip>
	);
}

/** Starts the **Resolve conflicts** quick action, off while another runs or the pull request does not offer it. */
export function ResolveConflictsButton({ quick }: { quick: QuickActionsProps }) {
	return (
		<Tooltip content="Resolve conflicts">
			<span className="inline-flex">
				<Button size="xs" variant="destructive-outline" className={ACTION_BUTTON} leadingIcon={IconExclamationTriangle} aria-label="Resolve conflicts"
					disabled={quick.pending !== null || !quick.actions.includes("resolve-conflicts")} onClick={() => quick.onRun("resolve-conflicts")}>
					<span className={ACTION_LABEL}>Resolve conflicts</span>
				</Button>
			</span>
		</Tooltip>
	);
}

/** **Update branch** and **Update with rebase**, which bring the base's new commits into the branch. */
export function UpdateBranchButtons({ send }: { send: SendPullRequest }) {
	const update = useAction(async (method: UpdateMethod) => { await send({ field: "update", method }); }, "Could not update the branch");
	return (
		<div className="flex flex-wrap gap-2">
			<Button size="xs" variant="outline" disabled={update.pending} onClick={() => update.run("merge")}>Update branch</Button>
			<Button size="xs" variant="outline" disabled={update.pending} onClick={() => update.run("rebase")}>Update with rebase</Button>
		</div>
	);
}
