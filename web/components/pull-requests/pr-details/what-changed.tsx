/** **What changed**: the pull request's outline at the top of Summary, so a reader learns what it does before any diff line. */
import type { PullRequestDetail } from "../../../../src/shared/github";
import { pullRequestOutline } from "../../../pull-request-outline";
import { LineCounts } from "../../line-counts";
import { SummarySection } from "./section";

/** The most headlines a theme lists before it counts the rest. */
const MAX_HEADLINES = 5;

function plural(count: number, one: string, many: string): string {
	return `${count} ${count === 1 ? one : many}`;
}

/** The tier line: how many source files the pull request changes, and how many tests and generated files besides. */
function tierLine({ source, test, generated }: Record<"source" | "test" | "generated", number>, listed: number, changed: number): string {
	const parts = [plural(source, "source file", "source files")];
	if (test > 0) parts.push(plural(test, "test", "tests"));
	if (generated > 0) parts.push(plural(generated, "generated file", "generated files"));
	return `${parts.join(", ")}${listed < changed ? `, among the first ${listed} of ${changed} files` : ""}`;
}

export function WhatChanged({ detail }: { detail: PullRequestDetail }) {
	const { areas, themes, tiers } = pullRequestOutline(detail.files, detail.commits);
	if (detail.files.length === 0 && themes.length === 0) return null;
	return (
		<SummarySection title="What changed">
			<div className="space-y-3 text-xs">
				{detail.files.length > 0 && (
					<div className="space-y-1">
						<p className="text-muted-foreground">{tierLine(tiers, detail.files.length, detail.changedFiles)}</p>
						{areas.length > 0 && (
							<ul aria-label="Areas" className="space-y-0.5">
								{areas.map(area => (
									<li key={area.name} className="flex min-w-0 items-center gap-2">
										<code className="min-w-0 truncate font-mono text-foreground">{area.name}</code>
										<span className="shrink-0 text-muted-foreground">{plural(area.files, "file", "files")}</span>
										<LineCounts added={area.added} removed={area.removed} className="ml-auto" />
									</li>
								))}
							</ul>
						)}
					</div>
				)}
				{themes.map(theme => (
					<div key={theme.label} className="space-y-0.5">
						<p className="font-medium">{theme.label}</p>
						<ul className="list-disc space-y-0.5 pl-4 marker:text-muted-foreground">
							{theme.headlines.slice(0, MAX_HEADLINES).map(headline => <li key={headline} className="break-words">{headline}</li>)}
							{theme.headlines.length > MAX_HEADLINES && <li className="list-none text-muted-foreground">{plural(theme.headlines.length - MAX_HEADLINES, "more commit", "more commits")}</li>}
						</ul>
					</div>
				))}
			</div>
		</SummarySection>
	);
}
