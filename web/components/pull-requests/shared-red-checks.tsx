/**
 * The checks red on many open pull requests of a repository, shown once above its tables instead of as a red mark on each
 * of them, each with a button that starts one session to fix it on the default branch.
 */
import { IconCircleX } from "central-icons";
import { createContext, useContext, useState } from "react";
import type { PullRequestSummary } from "../../../src/shared/github";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { fontWeights } from "@/lib/font-weight";
import { readPinnedSkill } from "../../pinned-skill";
import { hashForPullRequests } from "../../routing";
import { fixOnBaseBranch, fixOnBasePrompt, type SharedRedCheck, sharedChecksOf } from "../../shared-red-checks";
import type { SharedCheck } from "../../../src/pull-request-actions";
import { useDashboardActions } from "../dashboard-context";
import { QUICK_ACTION_ICON } from "../quick-actions";

const NONE: SharedRedCheck[] = [];

/** The checks red on many open pull requests of the repositories the page shows. */
export const SharedRedChecksContext = createContext<readonly SharedRedCheck[]>(NONE);

/** The failing checks of `pr` red on the default branch too, with the branch they likely broke on. */
export function useSharedChecks(pr: PullRequestSummary): { shared: SharedCheck[]; base: string } {
	const all = useContext(SharedRedChecksContext);
	const shared = sharedChecksOf(all, pr);
	return { shared, base: all.find(red => shared.some(check => check.name === red.check))?.base ?? pr.base };
}

/** A shared red check: which check, on how many pull requests, which ones, and a button that starts one session to fix it on the default branch. */
function SharedRedCheckRow({ red }: { red: SharedRedCheck }) {
	const { start } = useDashboardActions();
	const [started, setStarted] = useState(false);
	const { check, base, pullRequests } = red;
	const fix = () => {
		setStarted(true);
		start({
			kind: "new",
			cwd: red.cwd,
			prompt: fixOnBasePrompt(red),
			images: [],
			branch: { kind: "new", name: fixOnBaseBranch(red), base },
			model: null,
			thinking: null,
			skill: readPinnedSkill(),
			projectId: null,
			stepIds: [],
			private: false,
			machine: null,
		});
	};
	return (
		<li className="flex items-center gap-3 px-3 py-2">
			<IconCircleX aria-hidden className="size-4 shrink-0 text-destructive-foreground" />
			<div className="min-w-0 flex-1">
				<p className="truncate text-sm">
					<span style={{ fontVariationSettings: fontWeights.semibold }}>{check}</span> is red on {pullRequests.length} PRs, likely broken on {base}
				</p>
				<p className="flex min-w-0 items-center gap-x-1.5 text-xs text-muted-foreground">
					<span className="min-w-0 truncate">
						{pullRequests.map((pr, index) => (
							<span key={pr.number}>
								{index > 0 && ", "}
								<Tooltip content={pr.title}>
									<a href={hashForPullRequests(pr)} className="tabular-nums hover:text-foreground hover:underline">
										#{pr.number}
									</a>
								</Tooltip>
							</span>
						))}
					</span>
					<span aria-hidden>·</span>
					<span className="shrink-0">Fix CI on them leaves it alone</span>
				</p>
			</div>
			<Tooltip content={`Start one session that fixes ${check} on a new branch from ${base}`}>
				<Button size="compact" variant="outline" leadingIcon={QUICK_ACTION_ICON["fix-ci"]} disabled={started} onClick={fix}>
					{started ? "Started" : `Fix on ${base}`}
				</Button>
			</Tooltip>
		</li>
	);
}

/** The checks of `checks` in a card shaped like the page's tables, titled after the branch they likely broke on; nothing when there are none. */
export function SharedRedChecks({ checks, repoName }: { checks: readonly SharedRedCheck[]; repoName?: boolean }) {
	if (checks.length === 0) return null;
	const base = checks[0]!.base;
	const headingId = `shared-red-${checks[0]!.repo.replace(/\W/g, "-")}`;
	return (
		<section aria-labelledby={headingId} className="rounded-md border border-border">
			<div className="flex items-center gap-2 rounded-t-md bg-muted/50 px-3 py-1.5">
				<h3 id={headingId} className="flex items-center gap-2 text-sm font-medium">
					{repoName ? `Red on ${checks[0]!.name}'s ${base}` : `Red on ${base}`}
					<span className="text-xs tabular-nums text-foreground" style={{ fontVariationSettings: fontWeights.semibold }}>
						{checks.length}
					</span>
				</h3>
			</div>
			<ul aria-labelledby={headingId} className="divide-y divide-border border-t border-border">
				{checks.map(red => (
					<SharedRedCheckRow key={red.check} red={red} />
				))}
			</ul>
		</section>
	);
}
