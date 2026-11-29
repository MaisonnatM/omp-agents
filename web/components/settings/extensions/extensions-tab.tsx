import { IconArrowRotateClockwise, IconExclamationCircle, IconPlusSmall } from "central-icons";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { ERROR_TEXT } from "../../form-dialog";
import { Callout } from "../../integrations/integration-row";
import { SearchField } from "../../search-field";
import { SegmentedTab, SegmentedTabPanel, SegmentedTabs, SegmentedTabsList } from "../../segmented-tabs";
import { Choice } from "./choice";
import { ContributionDialog } from "./contribution-dialog";
import { DiscoverView } from "./discover-view";
import { InstallDialog } from "./install-dialog";
import { InstalledView } from "./installed-view";
import { ConfirmationDialog, ScriptApprovalDialog } from "./operation-dialogs";
import { PreviewView } from "./preview-view";
import { KIND, type View } from "./shared";
import { SourcesView } from "./sources-view";
import { useExtensions } from "./use-extensions";

const TABS: { value: View; label: string }[] = [
	{ value: "installed", label: "Installed" },
	{ value: "discover", label: "Discover" },
	{ value: "preview", label: "Preview" },
	{ value: "sources", label: "Sources" },
];

export function ExtensionsTab({ cwd, active, onSaved }: { cwd: string | null; active: boolean; onSaved: () => void }) {
	const id = useId();
	const ext = useExtensions(cwd, active, onSaved);
	const {
		view,
		setView,
		read,
		snapshot,
		busy,
		error,
		job,
		operation,
		retry,
		refresh,
		setInstall,
		install,
		confirmation,
		setConfirmation,
		preview,
		query,
		setQuery,
		kind,
		setKind,
		scopeFilter,
		setScopeFilter,
		sourceFilter,
		setSourceFilter,
	} = ext;
	return (
		<div className="flex h-full min-h-0 flex-col">
			<SegmentedTabs value={view} onValueChange={(value) => setView(value as View)} className="flex h-full min-h-0 flex-col">
				<div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
					<SegmentedTabsList aria-label="Extension library" className="max-w-full overflow-x-auto">
						{TABS.map((tab) => (
							<SegmentedTab key={tab.value} value={tab.value}>
								{tab.label}
							</SegmentedTab>
						))}
					</SegmentedTabsList>
					<div className="flex flex-wrap gap-2">
						<Button size="compact" variant="ghost" leadingIcon={IconArrowRotateClockwise} loading={read.refreshing} disabled={busy} onClick={refresh}>
							Refresh
						</Button>
						<Button size="compact" variant="secondary" leadingIcon={IconPlusSmall} disabled={busy} onClick={() => setInstall({ entry: null })}>
							Install package
						</Button>
						<Button size="compact" variant="outline" render={<a href="#get-started" />}>
							Starter kit setup
						</Button>
					</div>
				</div>
				<div className="shrink-0 space-y-2 px-4 py-3">
					<p className="text-xs text-muted-foreground">
						Installed packages and the selected workspace's discovery preview. This does not inspect running sessions. Start a new session after changes;
						/reload-plugins only refreshes skills and commands.
					</p>
					{read.error && (
						<p role="alert" className={ERROR_TEXT}>
							{read.error}
						</p>
					)}
					{error && (
						<p role="alert" className={ERROR_TEXT}>
							{error}
						</p>
					)}
					{snapshot && snapshot.diagnostics.length > 0 && (
						<Callout tone="warning" icon={IconExclamationCircle}>
							<details>
								<summary className="cursor-pointer">{snapshot.diagnostics.length} inventory warnings</summary>
								<ul className="space-y-1 pt-2">
									{snapshot.diagnostics.map((message, i) => (
										<li key={`${i}:${message}`} className="break-words">
											{message}
										</li>
									))}
								</ul>
							</details>
						</Callout>
					)}
					<div role="status" className="space-y-1 text-xs">
						{job && (
							<>
								<p className={job.value.state === "failed" ? ERROR_TEXT : "text-muted-foreground"}>
									{job.value.state === "working"
										? "omp is applying the change…"
										: job.value.state === "needs-approval"
											? "Waiting for script approval."
											: job.value.state === "done"
												? job.value.message
												: job.value.error}
								</p>
								{job.value.warnings.map((warning, i) => (
									<p key={i}>{warning}</p>
								))}
								{(job.value.state === "working" || job.value.state === "needs-approval") && (
									<span
										role="progressbar"
										aria-label="Extension change"
										aria-valuetext={job.value.state === "needs-approval" ? "Waiting for script approval" : "Applying native change"}
										className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted"
									>
										<span className="block h-full w-full rounded-full bg-emerald-500 motion-safe:animate-pulse" />
									</span>
								)}
							</>
						)}
					</div>
					{job && <p className="break-all text-xs text-muted-foreground">Operation scope: {job.cwd ?? "User · all workspaces"}</p>}
					{operation.kind === "stalled" && (
						<Button size="compact" variant="outline" onClick={retry}>
							Check operation
						</Button>
					)}
				</div>
				{(view === "installed" || view === "preview") && (
					<div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-4 pb-3">
						<SearchField
							label="Search extensions"
							placeholder={view === "installed" ? "Search packages…" : "Search contributions…"}
							query={query}
							onQuery={setQuery}
							className="min-w-32 flex-1"
						/>
						{view === "installed" && (
							<>
								<Choice
									inline
									id={`${id}-filter`}
									label="Package kind"
									value={kind}
									options={[{ value: "all", label: "All packages" }, ...Object.entries(KIND).map(([value, label]) => ({ value, label }))]}
									onChange={setKind}
								/>
								<Choice
									inline
									id={`${id}-scope`}
									label="Scope"
									value={scopeFilter}
									options={[{ value: "all", label: "All scopes" }, { value: "user", label: "User" }, ...(cwd ? [{ value: "project", label: "Project" }] : [])]}
									onChange={setScopeFilter}
								/>
								<Choice
									inline
									id={`${id}-source-filter`}
									label="Source"
									value={sourceFilter}
									options={[
										{ value: "all", label: "All sources" },
										...[...new Set(snapshot?.packages.flatMap((pkg) => (pkg.source ? [pkg.source] : [])) ?? [])].map((value) => ({ value, label: value })),
									]}
									onChange={setSourceFilter}
								/>
							</>
						)}
					</div>
				)}
				<SegmentedTabPanel value="installed" className="min-h-0 flex-1 outline-none">
					<InstalledView ext={ext} />
				</SegmentedTabPanel>
				<SegmentedTabPanel value="discover" className="flex min-h-0 flex-1 flex-col outline-none">
					<DiscoverView ext={ext} />
				</SegmentedTabPanel>
				<SegmentedTabPanel value="preview" className="min-h-0 flex-1 overflow-y-auto outline-none">
					<PreviewView ext={ext} />
				</SegmentedTabPanel>
				<SegmentedTabPanel value="sources" className="min-h-0 flex-1 overflow-y-auto outline-none">
					<SourcesView ext={ext} />
				</SegmentedTabPanel>
			</SegmentedTabs>
			{install && snapshot && !confirmation && (
				<InstallDialog
					key={`${cwd}:${install.entry?.key ?? "new"}`}
					cwd={cwd}
					snapshot={snapshot}
					entry={install.entry}
					busy={busy}
					onClose={() => setInstall(null)}
					onConfirm={setConfirmation}
				/>
			)}
			{confirmation && <ConfirmationDialog ext={ext} confirmation={confirmation} />}
			<ScriptApprovalDialog ext={ext} />
			{preview && <ContributionDialog ext={ext} preview={preview} />}
		</div>
	);
}
