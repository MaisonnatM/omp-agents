import { IconCheckmark1, IconSquareBehindSquare1 } from "central-icons";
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
				<a href={run.href} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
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
				<CodeBlockTitle>Slack message</CodeBlockTitle>
				<CodeBlockActions>
					<Button variant="ghost" size="sm" onClick={copy} aria-label={copied ? "Copied" : "Copy for Slack"}>
						{copied ? <IconCheckmark1 className="size-4" /> : <IconSquareBehindSquare1 className="size-4" />}
						{copied ? "Copied" : "Copy for Slack"}
					</Button>
				</CodeBlockActions>
			</CodeBlockHeader>
			<div className="flex flex-col gap-2 px-3 py-2.5 text-sm leading-relaxed *:my-0! [&_li]:my-0!">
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
		</CodeBlock>
	);
}
