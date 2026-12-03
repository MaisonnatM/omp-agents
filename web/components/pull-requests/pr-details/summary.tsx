/** The Summary tab: the merge checklist, what changed, reviewers and labels, the description and its editor, and the comments. */
import { IconGroup1, IconPencil, IconPlusSmall, IconTag } from "central-icons";
import { type CSSProperties, type ReactNode, useState } from "react";
import { MAX_PULL_REQUEST_BODY, type PullRequestDetail } from "../../../../src/shared/github";
import { Button } from "@/components/ui/button";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { LabelsField, ReviewersField, type PullRequestOptionsRead, type SavePullRequest, type SendPullRequest } from "../pr-fields";
import { Reviewers } from "../avatars";
import { PullRequestMarkdown } from "../pr-markdown";
import { MetaRow } from "../../sheet-details";
import { MergeChecklist, type MergeChecklistProps } from "./merge-checklist";
import { Comments } from "./comments";
import { SummarySection } from "./section";
import { WhatChanged } from "./what-changed";

function LabelChips({ labels }: { labels: PullRequestDetail["labels"] }) {
	return (
		<span className="flex flex-wrap gap-1">
			{labels.map(label => (
				<span
					key={label.name}
					style={{ "--label": `#${label.color}` } as CSSProperties}
					className="max-w-48 min-w-0 truncate rounded-md border border-[color-mix(in_srgb,var(--label)_32%,transparent)] bg-[color-mix(in_srgb,var(--label)_12%,transparent)] px-2 py-0.5 text-xs"
				>
					{label.name}
				</span>
			))}
		</span>
	);
}

/** The description, which a save shows at once and sends in the background; a refusal puts the old one back under the details' alert. */
function Description({ detail, save }: { detail: PullRequestDetail; save: SavePullRequest }) {
	// The text being typed and the description it started from, `null` while the description shows.
	const [draft, setDraft] = useState<{ body: string; original: string } | null>(null);
	const submit = (): void => {
		if (draft === null) return;
		const { body, original } = draft;
		if (body !== original) save({ field: "body", body, original, ...(!body.trim() ? { allowEmpty: true } : {}) }, { body });
		setDraft(null);
	};
	const editing = draft !== null;
	return (
		// Keyed on editing, so a collapsed section opens again for its editor.
		<SummarySection
			key={String(editing)}
			title="Description"
			actions={
				!editing && (
					<Tooltip content="Edit description" delayDuration={QUICK_TOOLTIP_DELAY}>
						<Button size="icon-xs" variant="ghost-muted" aria-label="Edit description" onClick={() => setDraft({ body: detail.body, original: detail.body })}>
							<IconPencil className="size-3" />
						</Button>
					</Tooltip>
				)
			}
		>
			{draft !== null ? (
				<form
					className="space-y-2"
					onSubmit={event => {
						event.preventDefault();
						submit();
					}}
					onKeyDown={event => {
						if (event.key !== "Escape") return;
						event.preventDefault();
						event.stopPropagation();
						setDraft(null);
					}}
				>
					<textarea
						autoFocus
						aria-label="Pull request description"
						placeholder="Describe this pull request"
						value={draft.body}
						maxLength={MAX_PULL_REQUEST_BODY}
						rows={10}
						onChange={event => setDraft({ ...draft, body: event.target.value })}
						className="block max-h-[60vh] min-h-40 w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
					/>
					<div className="flex justify-end gap-1">
						<Button type="button" variant="ghost" size="xs" onClick={() => setDraft(null)}>
							Cancel
						</Button>
						<Button type="submit" variant="outline" size="xs">
							Save
						</Button>
					</div>
				</form>
			) : (
				<PullRequestMarkdown text={detail.body.trim() ? detail.body : "_No description provided._"} repo={detail} />
			)}
		</SummarySection>
	);
}

interface SummaryProps {
	detail: PullRequestDetail;
	options: PullRequestOptionsRead;
	save: SavePullRequest;
	send: SendPullRequest;
	/** What the **Merge checklist** needs beyond the details' own. */
	checklist: Omit<MergeChecklistProps, "detail" | "options" | "save" | "send">;
}

/** The trigger of a field that holds nothing yet: a quiet add control in place of a row that would read "None". */
function AddField({ name }: { name: string }) {
	return <span className="inline-flex items-center gap-1 text-muted-foreground"><IconPlusSmall aria-hidden className="size-3.5" />{name}</span>;
}
/** An empty field's button: as tall as a property row, as wide as its words. */
const ADD_BUTTON = "h-6 px-1.5 text-xs font-normal";

/**
 * The Summary tab: the merge checklist while the pull request can still merge, what changed, then labels and, once it
 * is merged or closed, reviewers while it has any, the description, and the comments the checklist does not list. An
 * empty reviewers or labels field folds into an add control under the outline.
 */
export function Summary({ detail, options, save, send, checklist }: SummaryProps) {
	const reviewers = (children: ReactNode, className?: string) => (
		<ReviewersField pr={detail} options={options} onChange={(change, reviewers) => save(change, { reviewers })} className={className}>
			{children}
		</ReviewersField>
	);
	const labels = (children: ReactNode, className?: string) => (
		<LabelsField detail={detail} options={options} save={save} className={className}>
			{children}
		</LabelsField>
	);
	const open = detail.state === "open" || detail.state === "draft";
	// The checklist's Reviews gate lists the reviewers and requests reviews while it shows.
	const hasReviewers = open || detail.reviewers.length > 0;
	const hasLabels = detail.labels.length > 0;
	return (
		<div>
			{open && <MergeChecklist detail={detail} options={options} save={save} send={send} {...checklist} />}
			<WhatChanged detail={detail} />
			<section className="space-y-2 px-4 pt-2.5 pb-1" aria-label="Pull request metadata">
				{hasReviewers && !open && (
					<MetaRow icon={IconGroup1} label="Reviewers">
						{reviewers(<Reviewers reviewers={detail.reviewers} />)}
					</MetaRow>
				)}
				{hasLabels && (
					<MetaRow icon={IconTag} label="Labels">
						{labels(<LabelChips labels={detail.labels} />)}
					</MetaRow>
				)}
				{(!hasReviewers || !hasLabels) && (
					<div className="-ml-1.5 flex flex-wrap items-center gap-1">
						{!hasReviewers && reviewers(<AddField name="Reviewer" />, ADD_BUTTON)}
						{!hasLabels && labels(<AddField name="Label" />, ADD_BUTTON)}
					</div>
				)}
			</section>
			<Description detail={detail} save={save} />
			<Comments detail={detail} save={save} send={send} withoutOpenThreads={open} />
		</div>
	);
}
