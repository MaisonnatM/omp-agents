/** The Approval withdrawn tag of a pull request, in its list row and its details header. */
import { IconExclamationTriangle } from "central-icons";
import { isBotAuthor, type PullRequestDetail } from "../../../src/shared/github";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { requestedLogins } from "./pr-fields";

interface WithdrawnApprovalTagProps {
	/** The pull request, from its details or its list row. */
	pr: Pick<PullRequestDetail, "state" | "reviewers" | "withdrawnApprovals">;
	/** Asks each of `logins` for a new review. */
	onAsk: (logins: string[]) => void;
	className?: string;
}

/**
 * **Approval withdrawn** on an open pull request while a reviewer whose approval was dismissed has not approved again, with
 * **Ask again** for those not asked yet; a bot has none, since GitHub's review requests here go to people.
 */
export function WithdrawnApprovalTag({ pr, onAsk, className }: WithdrawnApprovalTagProps) {
	const withdrawn = pr.withdrawnApprovals;
	if (!withdrawn?.length || pr.state === "merged" || pr.state === "closed") return null;
	const requested = requestedLogins(pr.reviewers);
	const askable = withdrawn.flatMap(({ reviewer }) => (isBotAuthor(reviewer) || requested.includes(reviewer.login) ? [] : [reviewer.login]));
	const after = (sha: string | null): string => (sha ? ` after ${sha}` : "");
	const ask = `Ask ${askable.join(" and ")} for a new review`;
	return (
		<span className={cn("flex min-w-0 items-center gap-1", className)}>
			<Tooltip content={withdrawn.map(({ reviewer, sha }) => `${reviewer.login}'s approval was withdrawn${after(sha)}`).join("\n")}>
				<span className="flex min-w-0 items-center gap-0.5 rounded-full bg-warning/10 px-1.5 text-[10px] leading-4 font-medium text-warning-foreground">
					<IconExclamationTriangle aria-hidden className="size-3 shrink-0" />
					<span className="truncate">Approval withdrawn{after(withdrawn[0]!.sha)}</span>
				</span>
			</Tooltip>
			{askable.length > 0 && (
				<Tooltip content={ask}>
					<button
						{...activityControl("pull-requests.ask-again")}
						type="button"
						aria-label={`Ask again: ${ask}`}
						onClick={() => onAsk(askable)}
						className="shrink-0 cursor-pointer rounded-full bg-muted px-1.5 text-[10px] leading-4 font-medium text-foreground outline-none hover:ring-1 hover:ring-current/40 focus-visible:ring-2 focus-visible:ring-ring"
					>
						Ask again
					</button>
				</Tooltip>
			)}
		</span>
	);
}
