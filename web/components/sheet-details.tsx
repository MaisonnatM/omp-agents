/** The parts of a pull request's details. */
import { IconSquareArrowTopRight } from "central-icons";
import type { IconComponent } from "@/lib/icon-context";
import type { ReactNode } from "react";
import type { PullRequestComment } from "../../src/shared/github";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { age } from "../labels";
import { GITHUB_PRESET, MessageMarkdown } from "./message-markdown";

/** What details show before they arrive: the loading line, or the error once the read failed. */
export function LoadNote({ loading, error }: { loading: string; error: string | null }) {
	if (error) return <p role="alert" className="text-sm text-destructive-foreground">{error}</p>;
	return <p className="text-sm text-muted-foreground">{loading}</p>;
}

/** A titled part of a pull request's or issue's details. */
export function DetailSection({ title, children }: { title: ReactNode; children: ReactNode }) {
	return (
		<section className="space-y-2">
			<h5 className="flex items-baseline gap-2 text-xs font-medium text-muted-foreground">{title}</h5>
			{children}
		</section>
	);
}

/** A property row's grid: its name in a narrow column, then its value; a row that folds open keeps its body in the value's column. */
export const META_ROW = "grid min-h-7 min-w-0 grid-cols-[6rem_minmax(0,1fr)] items-center gap-2 text-xs sm:min-h-6";
/** A property row's name, after its icon. */
export const META_ROW_LABEL = "flex items-center gap-1.5";

/** A property of the details: its icon and name in a narrow column, then its value, usually a picker that changes it. */
export function MetaRow({ icon: Icon, label, children }: { icon: IconComponent; label: string; children: ReactNode }) {
	return (
		<div className={META_ROW}>
			<span className={cn(META_ROW_LABEL, "text-muted-foreground")}>
				<Icon aria-hidden className="size-3.5" />
				{label}
			</span>
			<div className="min-w-0 text-foreground">{children}</div>
		</div>
	);
}

/** An external link that says where it goes. */
export function OutLink({ href, children }: { href: string; children: ReactNode }) {
	return (
		<a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline">
			{children}
			<IconSquareArrowTopRight className="size-3" />
		</a>
	);
}

/** Markdown from GitHub, whose raw HTML GitHub's sanitizing renders safely and whose unknown tags it unwraps. */
export function Markdown({ text, className }: { text: string; className?: string }) {
	return (
		<div className={cn("text-sm [&_img]:max-w-full", className)}>
			<MessageMarkdown text={text} preset={GITHUB_PRESET} />
		</div>
	);
}

interface CommentProps {
	/** What the comment says, when it was posted, and where it reads in full, which its time links to. */
	comment: Pick<PullRequestComment, "body" | "at" | "url">;
	/** The author's picture, before the name. */
	avatar?: ReactNode;
	author: string;
	/** What the comment did, after the author's name: "commented", "replied", "approved". */
	action: string;
}

/** A comment in a sheet's details: its author and what they did, when, then its markdown, indented by the avatar's width when there is one. */
export function Comment({ comment: { body, at, url }, avatar, author, action }: CommentProps) {
	const when = `${age(at)} ago`;
	return (
		<li className="space-y-1.5">
			<p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
				{avatar}
				<span className="font-medium text-foreground">{author}</span>
				{action}
				<Tooltip content={new Date(at).toLocaleString()}>
					<span>{url ? <OutLink href={url}>{when}</OutLink> : when}</span>
				</Tooltip>
			</p>
			{body.trim() && <Markdown text={body} className={avatar ? "pl-7" : undefined} />}
		</li>
	);
}
