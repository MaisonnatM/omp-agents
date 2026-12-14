/** `ActivityGroup`, a turn's tool calls, thinking, and narration in the transcript, with the contexts that show or fold them. */
import { IconAiBotHead, IconArrowCornerDownLeft, IconArrowRotateCounterClockwise, IconArrowsRepeat, IconBrain, IconBubbleAlert, IconBubbleQuestion, IconBug, IconChainLink1, IconChip, IconCircleCheck, IconCircleX, IconCode, IconCodeBrackets, IconConsole, IconFileEdit, IconFileText, IconFlag1, IconFolderOpen, IconGlobe, IconGraduateCap, IconHistory, IconHourglass, IconImac, IconImages1, IconLightBulb, IconNote1, IconPageAdd, IconPageTextSearch, IconPlugin1, IconPullRequest, IconPageSearch, IconShieldCheck, IconShip, IconSparklesTwo, IconTarget, IconTodos, IconToolbox, IconWindowApp } from "central-icons";
import { createContext, memo, type ReactElement, useContext, useState } from "react";
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import { type IconComponent, useIcon } from "@/lib/icon-context";
import { activityControl } from "../activity";
import { mediaSrc } from "../api";
import { durationWords } from "../labels";
import type { Block, GroupItem, ToolItem } from "../transcript-view";
import { useSecond } from "../use-minute";
import { CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockCopyButton, CodeBlockHeader, CodeBlockTitle } from "./ui/code-block";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "./ui/hover-card";
import { CodeLines, MessageMarkdown } from "./message-markdown";

/** omp's tool names (`pi-coding-agent/src/tools/builtin-names.ts`, plus its optional and extension tools). */
const TOOL_ICON: Record<string, IconComponent> = {
	read: IconFileText,
	write: IconPageAdd,
	edit: IconFileEdit,
	ast_edit: IconArrowsRepeat,
	ast_grep: IconPageSearch,
	bash: IconConsole,
	eval: IconCode,
	grep: IconPageTextSearch,
	glob: IconFolderOpen,
	find: IconFolderOpen,
	lsp: IconCodeBrackets,
	debug: IconBug,
	ida: IconChip,
	ask: IconBubbleQuestion,
	task: IconAiBotHead,
	wait: IconHourglass,
	yield: IconArrowCornerDownLeft,
	todo: IconTodos,
	goal: IconTarget,
	think: IconLightBulb,
	web_search: IconGlobe,
	web_fetch: IconChainLink1,
	fetch: IconChainLink1,
	browser: IconWindowApp,
	computer: IconImac,
	generate_image: IconImages1,
	github: IconPullRequest,
	ship_stage: IconShip,
	artifact: IconSparklesTwo,
	checkpoint: IconFlag1,
	rewind: IconHistory,
	context_notes: IconNote1,
	new_context: IconArrowRotateCounterClockwise,
	security_scan: IconShieldCheck,
	memory_edit: IconBrain,
	retain: IconBrain,
	recall: IconBrain,
	reflect: IconBrain,
	learn: IconGraduateCap,
	manage_skill: IconSparklesTwo,
	proc_kill: IconCircleX,
	report_issue: IconBubbleAlert,
};

/** Whether finished tool groups show their steps. The tools shortcut flips it for every pane. */
export const ToolsExpanded = createContext(false);

/** Whether tool rows and thinking text stay hidden. Each choice is this browser's, and every pane shares it. */
export interface ActivityVisibility {
	hideTools: boolean;
	hideThinking: boolean;
	toggleTools: () => void;
	toggleThinking: () => void;
}

export const ActivityVisibility = createContext<ActivityVisibility>({
	hideTools: false,
	hideThinking: false,
	toggleTools: () => {},
	toggleThinking: () => {},
});

export const HIDE_TOOL_CALLS_KEY = "omp-agents.hide-tool-calls";
export const HIDE_THINKING_KEY = "omp-agents.hide-thinking";

/** Opens the transcript's image viewer at image `at` of prompt or tool item `id`; outside a `Transcript` it does nothing. */
export const OpenImage = createContext<(id: string, at: number) => void>(() => {});

/** The images a tool's result returned, as thumbnails under its line; one opens large in the transcript's viewer. */
function ToolImages({ id, srcs, tool }: { id: string; srcs: string[]; tool: string }) {
	const openImage = useContext(OpenImage);
	const label = (index: number): string => `Image ${index + 1} from ${tool}`;
	return (
		<span className="-mt-1 ml-6 flex flex-wrap gap-1.5" data-tool-images>
			{srcs.map((src, index) => (
				// A result's images never change, so their order names them.
				<button
					{...activityControl("media-viewer.open")}
					key={index}
					type="button"
					aria-label={`Open ${label(index).toLowerCase()}`}
					onClick={() => openImage(id, index)}
					className="cursor-zoom-in overflow-hidden rounded-md outline-1 -outline-offset-1 outline-foreground/10"
				>
					<img src={mediaSrc(src)} alt={label(index)} loading="lazy" className="h-32 max-w-60 object-contain" />
				</button>
			))}
		</span>
	);
}

/** A running group's title, its time counting up each second from `from`; only it listens to the second's timer, so the group's lines skip each tick. */
function WorkingTitle({ from }: { from: number | null }) {
	// The shared clock's time is as old as its last tick when nothing else listens; the mount time holds until it ticks.
	const [mounted] = useState(Date.now);
	const now = Math.max(useSecond(), mounted);
	const took = from !== null && now >= from ? durationWords(now - from) : null;
	return <TraceTitle>{took ? `Working for ${took}` : "Working"}</TraceTitle>;
}

/** One line of an activity group: a narration, a thought, or a tool call. Memoized on its item, which a token leaves as it is unless the token is its own. */
const ActivityEntry = memo(function ActivityEntry({ entry }: { entry: GroupItem }) {
	if (entry.kind === "assistant") {
		return (
			<div className="py-1 text-sm" data-item="narration">
				<MessageMarkdown text={entry.text} />
			</div>
		);
	}
	if (entry.kind === "thinking") {
		return (
			<TraceCollapsible defaultOpen>
				<TraceCollapsibleTrigger>
					<TraceLine status={entry.streaming ? "running" : undefined}>
						<TraceIcon>
							<IconBrain />
						</TraceIcon>
						<TraceTitle>{entry.streaming ? "Thinking" : "Thought"}</TraceTitle>
					</TraceLine>
				</TraceCollapsibleTrigger>
				<TraceCollapsibleContent className="text-[13px]">
					<div data-thinking={entry.streaming ? "live" : "done"}>
						<MessageMarkdown text={entry.text} />
					</div>
				</TraceCollapsibleContent>
			</TraceCollapsible>
		);
	}
	const Icon = Object.hasOwn(TOOL_ICON, entry.name) ? TOOL_ICON[entry.name]! : entry.name.startsWith("mcp__") ? IconPlugin1 : IconToolbox;
	const line = (
		<TraceLine status={entry.status === "ok" ? undefined : entry.status}>
			<TraceIcon>
				<Icon />
			</TraceIcon>
			<TraceTitle>
				{entry.name}
				{entry.summary && <span className="text-muted-foreground/70"> {entry.summary}</span>}
			</TraceTitle>
		</TraceLine>
	);
	return (
		<>
			{entry.input || entry.output ? <ToolDetails entry={entry}>{line}</ToolDetails> : line}
			{entry.images && <ToolImages id={entry.id} srcs={entry.images} tool={entry.name} />}
		</>
	);
});

/** A tool line that shows the call's arguments and the start of its result in a card on hover. */
function ToolDetails({ entry, children }: { entry: ToolItem; children: ReactElement }) {
	return (
		<HoverCard delay={300} closeDelay={100}>
			<HoverCardTrigger render={<div data-slot="tool-line">{children}</div>} />
			<HoverCardContent side="bottom" align="start" className="code-lines w-[32rem] max-w-[90vw] space-y-2 p-3 text-xs" data-tool-details>
				{entry.input && <ToolDetailsBlock label="Input" text={entry.input} language={entry.name === "bash" ? "bash" : "json"} />}
				{entry.output && <ToolDetailsBlock label={entry.status === "error" ? "Error" : "Output"} text={entry.output} language={null} />}
			</HoverCardContent>
		</HoverCard>
	);
}

function ToolDetailsBlock({ label, text, language }: { label: string; text: string; language: string | null }) {
	return (
		<CodeBlock size="sm">
			<CodeBlockHeader>
				<CodeBlockTitle>{label}</CodeBlockTitle>
				<CodeBlockActions>
					<CodeBlockCopyButton value={text} />
				</CodeBlockActions>
			</CodeBlockHeader>
			<CodeBlockContent wrap className="max-h-48">
				<CodeLines text={text} language={language} />
			</CodeBlockContent>
		</CodeBlock>
	);
}

/** The verbs a finished group's title names its tool calls by, in order: what the work did, not how many tools it took. */
const WORK_KINDS: readonly { tools: readonly string[]; one: string; many: (count: number) => string }[] = [
	{ tools: ["edit", "write", "ast_edit"], one: "Made 1 edit", many: count => `Made ${count} edits` },
	{ tools: ["bash", "eval"], one: "ran 1 command", many: count => `ran ${count} commands` },
	{ tools: ["read", "grep", "glob", "find", "ast_grep", "lsp"], one: "read 1 file", many: count => `read ${count} files` },
	{ tools: ["web_search", "web_fetch", "fetch", "browser"], one: "searched the web", many: () => "searched the web" },
	{ tools: ["task"], one: "ran 1 subagent", many: count => `ran ${count} subagents` },
];

/** What a finished group did, by kind of tool call: `Made 3 edits, ran 2 commands`; empty when no call is of a named kind. */
export function workSummary(tools: readonly ToolItem[]): string {
	const parts = WORK_KINDS.flatMap(kind => {
		const count = tools.filter(tool => kind.tools.includes(tool.name)).length;
		return count === 0 ? [] : [count === 1 ? kind.one : kind.many(count)];
	});
	const text = parts.join(", ");
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * A turn's work: its tool calls, thinking, and the messages between them, under a line that says what it did and how
 * long it took. `from` and `to` as on its {@link Block}.
 */
export const ActivityGroup = memo(function ActivityGroup({ entries, from, to }: { entries: GroupItem[]; from: number | null; to: number | null }) {
	const expanded = useContext(ToolsExpanded);
	const { hideTools, hideThinking } = useContext(ActivityVisibility);
	const LoaderIcon = useIcon("loader");
	const tools = entries.filter((entry): entry is ToolItem => entry.kind === "tool");
	const running =
		tools.some(tool => tool.status === "running") || entries.some(entry => entry.kind !== "tool" && entry.streaming);
	const failed = tools.filter(tool => tool.status === "error").length;
	// A group that returned images stays open, so its images stay in sight.
	const pinned = tools.some(tool => tool.images);
	// A group seen open while it ran stays open when it finishes, so the lines being read do not fold away under the
	// reader; it shows folded again only once the transcript mounts anew, such as on a return to the session.
	const [ranHere, setRanHere] = useState(running);
	if (running && !ranHere) setRanHere(true);
	// Open while running, else as `expanded` says; a manual toggle wins until `expanded` flips.
	const [toggle, setToggle] = useState<{ open: boolean; expanded: boolean } | null>(null);
	const open = toggle?.expanded === expanded ? toggle.open : running || ranHere || expanded || pinned;
	const end = to ?? Math.max(...entries.map(entry => entry.at ?? 0));
	const took = from !== null && end >= from ? durationWords(end - from) : null;
	const did = workSummary(tools);
	const title = [did || (tools.length ? "Worked" : took ? "Thought" : ""), took].filter(Boolean).join(" · ") || "Thought";
	const count = tools.length ? `${tools.length} tool${tools.length === 1 ? "" : "s"}` : "";
	const visible = entries.filter(entry =>
		entry.kind === "thinking" ? !hideThinking : entry.kind === "tool" ? !hideTools : entry.text.trim() !== "",
	);
	return (
		<TraceCollapsible open={open} onOpenChange={next => setToggle({ open: next, expanded })} className="max-w-2xl self-start">
			<TraceCollapsibleTrigger {...activityControl("transcript.activity-group")}>
				<TraceLine status={running ? "running" : undefined}>
					<TraceIcon>{running ? <LoaderIcon className="animate-spin" /> : tools.length ? <IconCircleCheck /> : <IconBrain />}</TraceIcon>
					{running ? (
						<WorkingTitle from={from} />
					) : (
						<TraceTitle>
							{title}
							{count && <span className="text-muted-foreground/70"> · {count}</span>}
							{failed > 0 && <span className="text-destructive"> · {failed} failed</span>}
						</TraceTitle>
					)}
				</TraceLine>
			</TraceCollapsibleTrigger>
			<TraceCollapsibleContent>
				<Trace>
					{visible.map(entry => (
						<ActivityEntry key={entry.id} entry={entry} />
					))}
				</Trace>
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
});
