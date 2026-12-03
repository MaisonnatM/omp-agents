import { IconArrowRotateClockwise } from "central-icons";
import { useMemo, useState } from "react";
import type { ControlId } from "../../../src/shared/activity";
import type { ChangedEntry, SessionChanges } from "../../../src/shared/changes";
import { sourceLines } from "../../../src/shared/file-tiers";
import type { View } from "../../../src/shared/sessions";
import type { ChangedFile } from "../../../src/shared/transcript";
import { activityControl } from "../../activity";
import { changesPathOf } from "../../changes-model";
import { useRead } from "../../reads";
import { Button } from "@/components/ui/button";
import { TabItem, Tabs, TabsList } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { SizeProvider } from "@/lib/size-context";
import { SourceLineCounts } from "../line-counts";
import { LoadNote } from "../sheet-details";
import { ChangesExplorer } from "./changes-explorer";
import { ExplorerDialog } from "./explorer-dialog";
import { IntentSummary } from "./intent-summary";

/** Which of a session's changes show: every file its checkout changed, or the ones its own calls changed. */
export type ChangesScope = "all" | "session";

/**
 * The scope a session's changes open in, the same in the Diffs tab and the changes dialog: the session's own files when it
 * changed any and the file asked for is one of them, else every file.
 */
export function defaultScope(files: readonly ChangedEntry[], asked: string | null): ChangesScope {
	const own = files.filter(file => file.session);
	if (own.length === 0) return "all";
	return asked === null || own.some(file => file.path === asked) ? "session" : "all";
}

interface ScopeTabsProps {
	scope: ChangesScope;
	onScope: (scope: ChangesScope) => void;
	/** The checkout's changed files, which the badges count. */
	files: readonly ChangedEntry[] | null;
	/** The Activity controls the two tabs record, if any. */
	controls?: Record<ChangesScope, ControlId>;
}

/** **All** and **This session**, with how many files each holds, as the Diffs tab and the changes dialog both switch them. */
export function ScopeTabs({ scope, onScope, files, controls }: ScopeTabsProps) {
	const sessionCount = files?.filter(file => file.session).length ?? 0;
	return (
		<SizeProvider size="compact">
			<Tabs value={scope} onValueChange={value => onScope(value as ChangesScope)}>
				<TabsList aria-label="Which changes">
					<TabItem {...(controls && activityControl(controls.all))} value="all" label="All" badge={files?.length || undefined} tooltip="Every file the checkout changed against its branch base" />
					<TabItem {...(controls && activityControl(controls.session))} value="session" label="This session" badge={sessionCount || undefined} tooltip="The files this session's own edit and write calls changed" />
				</TabsList>
			</Tabs>
		</SizeProvider>
	);
}

interface SessionChangesDialogProps {
	sessionId: string;
	/** The view whose latest reply the summary over the files quotes. */
	view: View;
	/** The session's directory, which the Overview tab's paths are relative to. */
	cwd: string | null;
	/** The file to open first, as the Overview tab names it. */
	path: string;
	/** The session's own changed files: each change reads the list again. */
	work: ChangedFile[] | null;
	/** A turn that starts or ends reads the list again, since bash and subagents change files without telling the page. */
	working: boolean;
	onClose: () => void;
}

/**
 * The files a session changed, over the page as an editor shows them: what its checkout changed against its branch base
 * and what its own calls changed; another file opens in place.
 */
export function SessionChangesDialog({ sessionId, view, cwd, path, work, working, onClose }: SessionChangesDialogProps) {
	const [chosen, setScope] = useState<ChangesScope | null>(null);
	const [reads, setReads] = useState(0);
	const [picked, setPicked] = useState<string | null>(null);
	const edits = work?.reduce((count, file) => count + file.changes.length, 0) ?? 0;
	const version = `${reads}:${working}:${edits}`;
	const list = useRead<SessionChanges>(`/api/changes?session=${encodeURIComponent(sessionId)}`, version);
	const changes = list.data;
	const asked = useMemo(() => (changes ? changesPathOf(path, cwd, changes.root, changes.files) : null), [changes, path, cwd]);
	const scope = chosen ?? (changes ? defaultScope(changes.files, asked) : "session");
	const files = useMemo(() => (changes?.files ?? []).filter(file => scope === "all" || file.session), [changes, scope]);

	const { source, all } = sourceLines(files);
	const title = (
		<>
			Changes
			{changes && (
				<span className="ml-2 font-normal text-muted-foreground">
					{changes.root === null ? "Not a git checkout" : `${changes.branch ?? "detached HEAD"} against ${changes.base?.ref ?? "HEAD"}`} · {files.length} {files.length === 1 ? "file" : "files"}{" "}
					<SourceLineCounts source={source} all={all} />
				</span>
			)}
		</>
	);
	const actions = (
		<>
			<ScopeTabs scope={scope} onScope={setScope} files={changes?.files ?? null} controls={{ all: "changes-dialog.scope.all", session: "changes-dialog.scope.session" }} />
			<Tooltip content="Read the changes again" side="bottom">
				<Button {...activityControl("changes-dialog.refresh")} variant="ghost" size="icon-compact" className="text-muted-foreground" aria-label="Read the changes again" loading={list.refreshing} onClick={() => setReads(count => count + 1)}>
					<IconArrowRotateClockwise />
				</Button>
			</Tooltip>
		</>
	);
	return (
		<ExplorerDialog title={title} actions={actions} onClose={onClose}>
			{!changes ? (
				<div className="px-4 py-3">
					<LoadNote loading="Reading changes…" error={list.error && `Cannot load the changes: ${list.error}`} />
				</div>
			) : files.length === 0 ? (
				<p className="m-auto text-sm text-muted-foreground">
					{scope === "session" ? "This session's own calls changed no file." : changes.root === null ? "The session changed no file." : "Nothing changed against the base."}
				</p>
			) : (
				<>
					<IntentSummary view={view} className="flex shrink-0 flex-col gap-0.5 border-b border-border px-4 py-2 text-[13px]" />
					<ChangesExplorer
						files={files}
						path={picked ?? asked}
						onPick={setPicked}
						fileUrl={file => `/api/changes/file?session=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(file)}`}
						version={version}
					/>
				</>
			)}
		</ExplorerDialog>
	);
}
