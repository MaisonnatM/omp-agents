import { IconArchive, IconFolder1, IconLayoutColumn, IconPin, IconPullRequest, IconSettingsGear1, IconSquareBehindSquare1, IconUnpin, IconWindowApp } from "central-icons";
import { pullRequestUrl } from "../src/shared/github";
import type { ArchiveChange } from "../src/shared/archived";
import { conversationView, type PastSession, type RosterHost, type View } from "../src/shared/sessions";
import type { ActionGroup, ActionRun, PaletteAction } from "./command-palette";
import { CONFIRM_PRIVATE_END } from "./labels";
import type { OpenMode } from "./routing";
import { isPrivateHost } from "./sessions";

/** A session as a row lists it: running, or past. */
export type SessionEntry = { kind: "live"; host: RosterHost } | { kind: "past"; session: PastSession };

/** How a session action runs; none pushes a palette view, since a row's menu runs them too. */
export type SessionRun = Exclude<ActionRun, { kind: "push" }>;

export interface SessionActionContext {
	/** The session shows in a pane, which leaves out Open in split. */
	onScreen: boolean;
	pinned: boolean;
	/** The user archived this conversation. */
	archived: boolean;
	/** This live session is waiting for the server to finish ending it. */
	ending: boolean;
	open: (view: View, mode: OpenMode) => void;
	togglePin: (sessionId: string) => void;
	changeArchived: (change: ArchiveChange) => void;
	end: (instanceId: string) => void;
	/** Open the session's workspace in Settings, or `null` when the sidebar cannot pick that workspace. */
	workspaceSettings: (() => void) | null;
}

export const viewOf = (entry: SessionEntry): View =>
	conversationView(entry.kind === "live" ? entry.host.sessionId : entry.session.sessionId);

/**
 * What a session's row menu and the command palette offer for it, in groups a separator sets apart. Open comes first,
 * so Enter runs it in the palette, and Open in split second, for ⌘Enter. Archive, last, hides the conversation from the
 * sidebar and ends its omp when the server controls it: a dashboard session, or a terminal room shared writable.
 * Unarchive brings an archived one back.
 */
export function sessionActions(entry: SessionEntry, context: SessionActionContext): [ActionGroup<SessionRun>, ...ActionGroup<SessionRun>[]] {
	const row = entry.kind === "live" ? entry.host : entry.session;
	const { sessionId } = row;
	const view = viewOf(entry);
	const opening: ActionGroup<SessionRun> = [
		{ id: "open", title: "Open", icon: IconWindowApp, run: { kind: "do", fn: () => context.open(view, "replace") } },
		...(context.onScreen ? [] : [{ id: "split", title: "Open in split", icon: IconLayoutColumn, run: { kind: "do", fn: () => context.open(view, "split") } } as const]),
		{
			id: "pin",
			title: context.pinned ? "Unpin" : "Pin",
			icon: context.pinned ? IconUnpin : IconPin,
			chord: { key: "p", mod: true, shift: true },
			run: { kind: "do", fn: () => context.togglePin(sessionId) },
		},
	];
	const [firstLink, ...otherLinks]: PaletteAction<SessionRun>[] = [
		...row.pullRequests.map(pr => ({
			id: `pr:${pullRequestUrl(pr)}`,
			title: `Open ${pr.repo}#${pr.number}`,
			icon: IconPullRequest,
			run: { kind: "link", href: pullRequestUrl(pr), external: true } as const,
		})),
		...(context.workspaceSettings ? [{ id: "settings", title: "Workspace settings", icon: IconSettingsGear1, run: { kind: "do", fn: context.workspaceSettings } } as const] : []),
	];
	const links: ActionGroup<SessionRun>[] = firstLink ? [[firstLink, ...otherLinks]] : [];
	const copies: ActionGroup<SessionRun> = [
		{ id: "copy-path", title: "Copy path", icon: IconFolder1, chord: { key: "c", mod: true, shift: true }, run: { kind: "do", fn: () => void navigator.clipboard.writeText(row.cwd) } },
		{ id: "copy-id", title: "Copy session ID", icon: IconSquareBehindSquare1, run: { kind: "do", fn: () => void navigator.clipboard.writeText(sessionId) } },
	];
	if (context.archived) {
		return [opening, ...links, copies, [{ id: "unarchive", title: "Unarchive", icon: IconArchive, run: { kind: "do", fn: () => context.changeArchived({ op: "unarchive", sessionIds: [sessionId] }) } }]];
	}
	const endable = entry.kind === "live" && entry.host.control.phase === "live" && !entry.host.control.readOnly ? entry.host : null;
	const archive = (): void => {
		context.changeArchived({ op: "archive", sessionIds: [sessionId] });
		if (endable) context.end(endable.instanceId);
	};
	return [
		opening,
		...links,
		copies,
		[
			{
				id: "archive",
				title: context.ending ? "Archiving…" : "Archive",
				icon: IconArchive,
				disabled: context.ending,
				...(endable ? { tone: "destructive" as const } : {}),
				...(endable && isPrivateHost(endable) ? { confirm: CONFIRM_PRIVATE_END } : {}),
				run: { kind: "do", fn: archive },
			},
		],
	];
}
