/** The settings tab for omp's request usage by time, model, workspace, agent, tool, and session, and the context sources that fill it. */
import { lazy, Suspense, useEffect } from "react";
import type { Analytics, AnalyticsSession } from "../../../src/shared/analytics";
import { hashForSession } from "../../../src/shared/sessions";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { folderName, modelLabel, modelOrg, providerLabel, readTime } from "../../labels";
import { analyticsStore } from "../../reads";
import { OrgIcon } from "../org-icon";
import { LoadNote } from "../sheet-details";
import { compact, dollars, full, percent } from "./analytics-format";
import { ContextSources } from "./context-sources";
import { RangePicker, useRangedRead } from "./range";
import { Count, RowHead, Table } from "./table";

// `recharts` is a chunk of its own, loaded when the tab first draws its chart.
const ProviderTrend = lazy(() => import("./provider-trend").then(module => ({ default: module.ProviderTrend })));


/** How many of a session's models its row names before `+N`. */
const SESSION_MODELS = 3;

/** A session's models by name, heaviest first: providers serving the same model read once. */
function sessionModels(selectors: string[]): string {
	const labels = [...new Set(selectors.map(selector => modelLabel(selector)))];
	const shown = labels.slice(0, SESSION_MODELS).join(", ");
	return labels.length > SESSION_MODELS ? `${shown} +${labels.length - SESSION_MODELS}` : shown;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
	return (
		<div className="min-w-0 rounded-md border border-border px-4 py-3">
			<p className="text-xs text-muted-foreground">{label}</p>
			<p className="mt-1 text-xl font-medium tabular-nums">{value}</p>
			{hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
		</div>
	);
}

function AgentSplit({ agents }: { agents: Analytics["agents"] }) {
	const entries = [
		{ key: "main", label: "Main agent", color: "bg-primary" },
		{ key: "subagent", label: "Subagents", color: "bg-chart-2" },
		{ key: "advisor", label: "Advisor", color: "bg-chart-3" },
	] as const;
	const total = entries.reduce((sum, { key }) => sum + agents[key], 0);
	return (
		<section className="space-y-3" aria-labelledby="analytics-agents">
			<h3 id="analytics-agents" className="text-sm font-medium">Agent types</h3>
			<div className="flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={entries.map(({ key, label }) => `${label}: ${percent.format(total ? agents[key] / total : 0)}`).join(", ")}>
				{entries.map(({ key, color }) => <span key={key} className={color} style={{ width: `${total ? (agents[key] / total) * 100 : 0}%` }} />)}
			</div>
			<ul className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
				{entries.map(({ key, label, color }) => (
					<li key={key} className="flex items-center gap-2">
						<span className={`size-2 rounded-full ${color}`} aria-hidden="true" />
						{label}{" "}
						<Tooltip content={`${full.format(agents[key])} tokens`}>
							<span className="tabular-nums text-muted-foreground">{compact.format(agents[key])} · {percent.format(total ? agents[key] / total : 0)}</span>
						</Tooltip>
					</li>
				))}
			</ul>
		</section>
	);
}

function SessionRow({ session }: { session: AnalyticsSession }) {
	const { sessionId, title, listed, workspace, usage, subagentTokens, models, lastAt } = session;
	const name = title ?? (listed ? (folderName(workspace) ?? "Untitled session") : "Deleted session");
	return (
		<tr>
			<RowHead className="max-w-48">
				{listed ? (
					<Tooltip content={name}>
						<a href={hashForSession(sessionId)} className="block truncate rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-ring">{name}</a>
					</Tooltip>
				) : (
					<Tooltip content={`${sessionId}: its transcript is no longer on disk`}>
						<span className="block truncate font-normal text-muted-foreground">{name}</span>
					</Tooltip>
				)}
			</RowHead>
			<td className="max-w-32 border-t border-border py-2 ps-4 text-muted-foreground">
				<Tooltip content={workspace}>
					<span className="block truncate">{folderName(workspace) ?? workspace}</span>
				</Tooltip>
			</td>
			<Count tooltip={`${full.format(usage.tokens.total)} tokens`}>{compact.format(usage.tokens.total)}</Count>
			<Count tooltip={`${full.format(subagentTokens)} subagent tokens`}>{percent.format(usage.tokens.total ? subagentTokens / usage.tokens.total : 0)}</Count>
			<Count>{dollars(usage.cost)}</Count>
			<td className="max-w-40 border-t border-border py-2 ps-4 text-end text-xs text-muted-foreground">
				<Tooltip content={models.join(", ")}>
					<span className="block truncate">{sessionModels(models)}</span>
				</Tooltip>
			</td>
			<Count tooltip={new Date(lastAt).toLocaleString()}>{readTime(lastAt)}</Count>
		</tr>
	);
}

function UsageBody({ data }: { data: Analytics }) {
	const { totals, series, providers, models, workspaces, agents, tools, sessions, range } = data;
	const labels = models.map(({ selector }) => modelLabel(selector));
	/** Model names more than one provider serves, which the models table tells apart by provider. */
	const sharedLabels = new Set(labels.filter((label, index) => labels.indexOf(label) !== index));
	return (
		<div className="space-y-9">
			<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
				<Stat label="Tokens" value={compact.format(totals.tokens.total)} hint={`${full.format(totals.tokens.input)} input · ${full.format(totals.tokens.output)} output`} />
				<Stat label="Estimated cost" value={dollars(totals.cost)} hint="API list price, not your subscription bill" />
				<Stat label="Requests" value={full.format(totals.requests)} hint={`${full.format(totals.failed)} failed`} />
				<Stat label="Cache hit rate" value={percent.format(totals.cacheRate)} hint={`${compact.format(totals.tokens.cacheRead)} read · ${compact.format(totals.tokens.cacheWrite)} written`} />
			</div>
			<Suspense fallback={<p role="status" className="flex h-[23rem] items-center justify-center text-xs text-muted-foreground">Drawing the chart…</p>}>
				<ProviderTrend series={series} providers={providers} range={range} />
			</Suspense>
			<div className="grid gap-9 xl:grid-cols-2">
				<section className="space-y-3" aria-labelledby="analytics-models">
					<h3 id="analytics-models" className="text-sm font-medium">Models</h3>
					<Table label="Models by token usage" columns={["Model", "Tokens", "Requests", "Cost", "Tokens/s"]}>
						{models.map(model => <tr key={model.selector}>
							<RowHead tooltip={model.selector}>
								<span className="inline-flex items-center gap-2">
									<OrgIcon org={modelOrg(model.selector)} className="size-4 shrink-0" />
									{modelLabel(model.selector)}
									{sharedLabels.has(modelLabel(model.selector)) && <span className="text-xs font-normal text-muted-foreground">{providerLabel(model.selector.slice(0, model.selector.indexOf("/")))}</span>}
								</span>
							</RowHead>
							<Count tooltip={`${full.format(model.tokens.total)} tokens`}>{compact.format(model.tokens.total)}</Count>
							<Count>{full.format(model.requests)}</Count>
							<Count>{dollars(model.cost)}</Count>
							<Count>{model.tokensPerSecond === null ? "–" : compact.format(model.tokensPerSecond)}</Count>
						</tr>)}
					</Table>
				</section>
				<section className="space-y-3" aria-labelledby="analytics-workspaces">
					<h3 id="analytics-workspaces" className="text-sm font-medium">Workspaces</h3>
					<Table label="Workspaces by token usage" columns={["Workspace", "Tokens", "Requests", "Cost"]}>
						{workspaces.map(workspace => <tr key={workspace.cwd}>
							<RowHead className="max-w-64 truncate" tooltip={workspace.cwd}>{folderName(workspace.cwd) ?? workspace.cwd}</RowHead>
							<Count tooltip={`${full.format(workspace.tokens.total)} tokens`}>{compact.format(workspace.tokens.total)}</Count>
							<Count>{full.format(workspace.requests)}</Count>
							<Count>{dollars(workspace.cost)}</Count>
						</tr>)}
					</Table>
				</section>
			</div>
			<AgentSplit agents={agents} />
			<section className="space-y-3" aria-labelledby="analytics-tools">
				<h3 id="analytics-tools" className="text-sm font-medium">Tools</h3>
				<Table label="Tool usage" columns={["Tool", "Calls", "Errors", "Attributed tokens"]}>
					{tools.map(tool => <tr key={tool.name}>
						<RowHead>{tool.name}</RowHead>
						<Count>{full.format(tool.calls)}</Count>
						<Count>{full.format(tool.errors)}</Count>
						<Count tooltip={`${full.format(Math.round(tool.tokenShare))} attributed tokens`}>{compact.format(tool.tokenShare)}</Count>
					</tr>)}
				</Table>
			</section>
			<section className="space-y-3" aria-labelledby="analytics-sessions">
				<h3 id="analytics-sessions" className="text-sm font-medium">Top sessions</h3>
				<Table label="Top 20 sessions by token usage" columns={["Session", "Workspace", "Tokens", "Subagents", "Cost", "Models", "Last active"]} textColumns={2} wide>
					{sessions.map(session => <SessionRow key={session.sessionId} session={session} />)}
				</Table>
			</section>
		</div>
	);
}

/** Analytics over the chosen range, refreshed while the tab shows: often while omp-stats indexes, slower after it finishes. */
export function AnalyticsTab({ active }: { active: boolean }) {
	const { range, setRange, data, error, switching } = useRangedRead(analyticsStore, "24h", active);
	useEffect(() => {
		if (!active) return;
		const timer = setInterval(() => void analyticsStore.refresh(range), data?.sync.phase === "syncing" ? 5_000 : 30_000);
		return () => clearInterval(timer);
	}, [active, range, data?.sync.phase]);
	return (
		<div className="space-y-7">
			<RangePicker range={range} onChange={setRange} />
			{data?.sync.phase === "syncing" && <p role="status" className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">Indexing sessions… {data.sync.total > 0 && `${full.format(data.sync.current)} of ${full.format(data.sync.total)}`}</p>}
			{data?.sync.phase === "error" && <p role="alert" className="text-sm text-destructive-foreground">Indexing failed. omp will retry: {data.sync.error}</p>}
			{error && data && <p role="alert" className="text-sm text-destructive-foreground">Cannot refresh analytics: {error}</p>}
			<div aria-busy={switching || undefined} className={cn("transition-opacity duration-150", switching && "opacity-50")}>
				{!data ? <LoadNote loading="Reading omp's usage…" error={error} /> : data.totals.requests === 0 ? (
					<div className="py-12 text-center text-sm text-muted-foreground">{data.sync.phase === "syncing" ? "Your session history is still being indexed." : "No requests in this time range."}</div>
				) : <UsageBody data={data} />}
			</div>
			<ContextSources range={range} active={active} />
		</div>
	);
}
