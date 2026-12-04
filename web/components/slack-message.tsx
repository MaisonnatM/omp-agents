import { IconCheckmark1, IconSlack, IconSquareBehindSquare1 } from "central-icons";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { type SlackInline, parseSlackMessage, slackHtml, slackText } from "../slack-message";
import { Button } from "./ui/button";
import { CodeBlock, CodeBlockActions, CodeBlockHeader, CodeBlockTitle } from "./ui/code-block";

function Inline({ run }: { run: SlackInline }): ReactNode {
	switch (run.kind) {
		case "text":
			return run.text;
		case "link":
			return (
				<a href={run.href} target="_blank" rel="noreferrer">
					{run.label}
				</a>
			);
		case "bold":
			return <strong className="font-medium">{run.text}</strong>;
		case "code":
			return <code className="rounded bg-muted px-1 font-mono text-[0.9em]">{run.text}</code>;
	}
}

const runsOf = (line: SlackInline[]): ReactNode => line.map((run, index) => <Inline key={index} run={run} />);

/**
 * A `slack` fence: the message as Slack shows it, and a copy that puts HTML on the clipboard beside the plain text, so
 * Slack's composer pastes real bullets and links rather than Markdown marks.
 */
export function SlackMessage({ source }: { source: string }) {
	const blocks = useMemo(() => parseSlackMessage(source), [source]);
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), 2000);
		return () => clearTimeout(timer);
	}, [copied]);
	const copy = () => {
		const item = new ClipboardItem({
			"text/html": new Blob([slackHtml(blocks)], { type: "text/html" }),
			"text/plain": new Blob([slackText(blocks)], { type: "text/plain" }),
		});
		navigator.clipboard
			.write([item])
			.then(() => setCopied(true))
			.catch(() => {});
	};
	return (
		<CodeBlock data-slot="slack-message">
			<CodeBlockHeader>
				<CodeBlockTitle className="flex items-center gap-1.5">
					<IconSlack className="size-3.5" />
					Slack message
				</CodeBlockTitle>
				<CodeBlockActions>
					<Button variant="outline" size="sm" onClick={copy} aria-label={copied ? "Copied" : "Copy for Slack"}>
						{copied ? <IconCheckmark1 className="size-4" /> : <IconSquareBehindSquare1 className="size-4" />}
						{copied ? "Copied" : "Copy for Slack"}
					</Button>
				</CodeBlockActions>
			</CodeBlockHeader>
			<div className="m-1.5 mt-2.5 flex gap-2.5 rounded-md bg-background px-3 py-3">
				<div aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-medium text-muted-foreground">
					You
				</div>
			<div className="flex min-w-0 flex-col gap-1.5 text-sm leading-relaxed [overflow-wrap:anywhere] *:my-0! [&_li]:my-0!">
				<div className="flex items-baseline gap-2 leading-none">
					<span className="font-medium">You</span>
					<span className="text-xs text-muted-foreground">now</span>
				</div>
				{blocks.map((block, index) =>
					block.kind === "paragraph" ? (
						<p key={index}>
							{block.lines.map((line, at) => (
								<span key={at}>
									{at > 0 && <br />}
									{runsOf(line)}
								</span>
							))}
						</p>
					) : block.kind === "bullets" ? (
						<ul key={index} className="list-disc ps-5">
							{block.items.map((item, at) => (
								<li key={at}>{runsOf(item)}</li>
							))}
						</ul>
					) : (
						<ol key={index} className="list-decimal ps-5">
							{block.items.map((item, at) => (
								<li key={at}>{runsOf(item)}</li>
							))}
						</ol>
					),
				)}
			</div>
			</div>
		</CodeBlock>
	);
}
