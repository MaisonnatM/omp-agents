import {
	IconArchive,
	IconBubbleWideNotification,
	IconFolder1,
	IconLayoutColumn,
	IconPencil,
	IconPin,
	IconPullRequest,
	IconSettingsGear1,
	IconSquareBehindSquare1,
	IconTrashCan,
	IconUnpin,
	IconWindowApp,
} from "central-icons";
import { pullRequestUrl } from "../src/shared/github";
import type { ArchiveChange } from "../src/shared/archived";
import { conversationView, type PastSession, type RosterHost, type View } from "../src/shared/sessions";
import { rowStatusOf } from "./attention";
import type { ActionGroup, ActionRun, PaletteAction } from "./command-palette";
import { CONFIRM_PRIVATE_END } from "./labels";
import type { OpenMode } from "./routing";
import { isPrivateHost } from "./sessions";

/** A session as a row lists it: running, or past. */
export type SessionEntry = { kind: "live"; host: RosterHost } | { kind: "past"; session: PastSession };

/** How a session action runs; none pushes a palette view, since a row's menu runs them too. */
export type SessionRun = Exclude<ActionRun, { kind: "push" }>;

export interface SessionActionContext {
	/** The session shows in a pane, which leaves out Open in split, and Mark as unread, which the look would read at once. */
	onScreen: boolean;
	pinned: boolean;
	/** The user archived this conversation. */
	archived: boolean;
	/** This live session is waiting for the server to finish ending it. */
	ending: boolean;
	open: (view: View, mode: OpenMode) => void;
	/** Turn the row's label into a field that renames the session, or `null` where no row shows, as in the palette. */
	rename: (() => void) | null;
	togglePin: (sessionId: string) => void;
	/** Make the turn live session `instanceId` last ended unread again. */
	markUnread: (instanceId: string) => void;
	changeArchived: (change: ArchiveChange) => void;
	end: (instanceId: string) => void;
	/** Delete conversation `sessionId` for good, or `null` where no second click confirms it, as in the palette. */
	deleteSession: ((sessionId: string) => void) | null;
	/** Open the session's workspace in Settings, or `null` when the sidebar cannot pick that workspace. */
	workspaceSettings: (() => void) | null;
}

/** A session's actions, as its row's menu sets them apart: `more` sits in a More submenu there, and trails in the palette. */
export interface SessionActions {
	opening: ActionGroup<SessionRun>;
	organizing: readonly PaletteAction<SessionRun>[];
	/** Archive or Unarchive, then Delete; nothing on a running conversation the dashboard cannot stop. */
	ending: readonly PaletteAction<SessionRun>[];
	/** The pull request links, Workspace settings, and the copies. */
	more: readonly PaletteAction<SessionRun>[];
}

/** What the second click on Delete reads in a row's menu. */
export const CONFIRM_DELETE = "Confirm delete?";

export const viewOf = (entry: SessionEntry): View =>
	conversationView(entry.kind === "live" ? entry.host.sessionId : entry.session.sessionId);

/**
 * What a session's row menu and the command palette offer for it, in the order ChatGPT's conversation menu does. Open
 * comes first, so Enter runs it in the palette, and Open in split second, for ⌘Enter. Rename, Pin, and Mark as unread
 * follow; then Archive, which hides the conversation from the sidebar and ends its omp, offered on a running one only
 * where the server controls it, a dashboard session or a terminal room shared writable, and Delete, which also removes
 * its files. Unarchive brings an archived one back. Only omp's own conversations, and a live one only where the server
 * controls it, rename or delete.
 */
export function sessionActions(entry: SessionEntry, context: SessionActionContext): SessionActions {
	const row = entry.kind === "live" ? entry.host : entry.session;
	const { sessionId } = row;
	const view = viewOf(entry);
	const endable = entry.kind === "live" && entry.host.control.phase === "live" && !entry.host.control.readOnly ? entry.host : null;
	const ownsFiles = entry.kind === "live" ? endable !== null : entry.session.source === "omp";
	const renamable = entry.kind === "live" ? entry.host.source === "dashboard" : entry.session.source === "omp";
	const unreadable = entry.kind === "live" && !context.onScreen && entry.host.lastTurn !== null && rowStatusOf(entry.host) === "read" ? entry.host : null;
	const { rename, deleteSession } = context;
	const opening: ActionGroup<SessionRun> = [
		{ id: "open", title: "Open", icon: IconWindowApp, run: { kind: "do", fn: () => context.open(view, "replace") } },
		...(context.onScreen ? [] : [{ id: "split", title: "Open in split", icon: IconLayoutColumn, run: { kind: "do", fn: () => context.open(view, "split") } } as const]),
	];
	const organizing: PaletteAction<SessionRun>[] = [
		...(rename && renamable ? [{ id: "rename", title: "Rename", icon: IconPencil, run: { kind: "do", fn: rename } } as const] : []),
		{
			id: "pin",
			title: context.pinned ? "Unpin" : "Pin",
			icon: context.pinned ? IconUnpin : IconPin,
			chord: { key: "p", mod: true, shift: true },
			run: { kind: "do", fn: () => context.togglePin(sessionId) },
		},
		...(unreadable ? [{ id: "mark-unread", title: "Mark as unread", icon: IconBubbleWideNotification, run: { kind: "do", fn: () => context.markUnread(unreadable.instanceId) } } as const] : []),
	];
	const more: PaletteAction<SessionRun>[] = [
		...row.pullRequests.map(pr => ({
			id: `pr:${pullRequestUrl(pr)}`,
			title: `Open ${pr.repo}#${pr.number}`,
			icon: IconPullRequest,
			run: { kind: "link", href: pullRequestUrl(pr), external: true } as const,
		})),
		...(context.workspaceSettings ? [{ id: "settings", title: "Workspace settings", icon: IconSettingsGear1, run: { kind: "do", fn: context.workspaceSettings } } as const] : []),
		{ id: "copy-path", title: "Copy path", icon: IconFolder1, chord: { key: "c", mod: true, shift: true }, run: { kind: "do", fn: () => void navigator.clipboard.writeText(row.cwd) } },
		{ id: "copy-id", title: "Copy session ID", icon: IconSquareBehindSquare1, run: { kind: "do", fn: () => void navigator.clipboard.writeText(sessionId) } },
	];
	const deleting: PaletteAction<SessionRun>[] =
		deleteSession && ownsFiles
			? [
					{
						id: "delete",
						title: "Delete",
						icon: IconTrashCan,
						tone: "destructive",
						disabled: context.ending,
						confirm: CONFIRM_DELETE,
						run: { kind: "do", fn: () => deleteSession(sessionId) },
					},
				]
			: [];
	if (context.archived) {
		return {
			opening,
			organizing,
			ending: [{ id: "unarchive", title: "Unarchive", icon: IconArchive, run: { kind: "do", fn: () => context.changeArchived({ op: "unarchive", sessionIds: [sessionId] }) } }, ...deleting],
			more,
		};
	}
	// Archiving a running conversation the dashboard cannot stop would hide it while it works.
	if (entry.kind === "live" && !endable) return { opening, organizing, ending: deleting, more };
	const archive = (): void => {
		context.changeArchived({ op: "archive", sessionIds: [sessionId] });
		if (endable) context.end(endable.instanceId);
	};
	return {
		opening,
		organizing,
		ending: [
			{
				id: "archive",
				title: context.ending ? "Archiving…" : "Archive",
				icon: IconArchive,
				disabled: context.ending,
				...(endable ? { tone: "destructive" as const } : {}),
				...(endable && isPrivateHost(endable) ? { confirm: CONFIRM_PRIVATE_END } : {}),
				run: { kind: "do", fn: archive },
			},
			...deleting,
		],
		more,
	};
}

/** `actions` as the palette lists them, which nests no submenu: the More group trails. */
export const paletteGroups = ({ opening, organizing, ending, more }: SessionActions): [ActionGroup<SessionRun>, ...ActionGroup<SessionRun>[]] => [
	opening,
	...[organizing, ending, more].filter((group): group is ActionGroup<SessionRun> => group.length > 0),
];
