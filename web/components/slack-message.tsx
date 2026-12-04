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
	const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
	useEffect(() => {
		if (copy === "idle") return;
		const timer = setTimeout(() => setCopy("idle"), 2000);
		return () => clearTimeout(timer);
	}, [copy]);
	const copyForSlack = () => {
		const item = new ClipboardItem({
			"text/html": new Blob([slackHtml(blocks)], { type: "text/html" }),
			"text/plain": new Blob([slackText(blocks)], { type: "text/plain" }),
		});
		navigator.clipboard.write([item]).then(
			() => setCopy("copied"),
			() => setCopy("failed"),
		);
	};
	return (
		<CodeBlock data-slot="slack-message">
			<CodeBlockHeader>
				<CodeBlockTitle>
					<IconSlack />
					Slack message
				</CodeBlockTitle>
				<CodeBlockActions>
					<Button variant="outline" size="sm" leadingIcon={copy === "copied" ? IconCheckmark1 : IconSquareBehindSquare1} onClick={copyForSlack}>
						{copy === "copied" ? "Copied" : copy === "failed" ? "Couldn't copy" : "Copy for Slack"}
					</Button>
				</CodeBlockActions>
			</CodeBlockHeader>
			<div className="flex min-w-0 flex-col gap-1.5 px-3 pt-2 pb-3 text-sm leading-relaxed [overflow-wrap:anywhere] *:my-0! [&_li]:my-0!">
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
