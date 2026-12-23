/** What the page records of how its user uses it, by registry id only, and the Settings › Activity answer. */
import { arrayOf, decoder, fields, type Guard, isNumber, isObject, isSafeInteger, isString, oneOf } from "../json";
import { ANALYTICS_RANGES, type AnalyticsRange } from "./analytics";
import type { ClientMsg } from "./protocol";
import { ACTIVITY_KINDS, ACTIVITY_VIAS, type ActivityEvent, type ActivityKind, type ActivityVia } from "./activity-event";

export { ACTIVITY_KINDS, ACTIVITY_VIAS, type ActivityEvent, type ActivityKind, type ActivityVia };

/** The `presence` keys. */
export type Presence = "foreground" | "background";

/** What a key may hold: lowercase ids, route paths, and spaces, so a title, a path under `/Users/`, or an identifier such as `ENG-12` never passes. */
export const ACTIVITY_KEY = /^[a-z0-9][a-z0-9/._ -]{0,79}$/;

const isKind = oneOf(ACTIVITY_KINDS);
const isVia = oneOf(ACTIVITY_VIAS);

/** An event the server stores: a known kind, a key {@link ACTIVITY_KEY} allows, a `via` on a command only, and a time in ms. The socket's parser and the page's kept outbox both check with it. */
export const isActivityEvent: Guard<ActivityEvent> = (value): value is ActivityEvent =>
	isObject(value) &&
	isKind(value.kind) &&
	typeof value.key === "string" &&
	ACTIVITY_KEY.test(value.key) &&
	isSafeInteger(value.at) &&
	value.at >= 0 &&
	(value.kind === "command" ? isVia(value.via) : value.via === null);

/** The one id of a feature across the fold, the inventory, and the reconcile script. */
export const featureId = (kind: ActivityKind, key: string): string => `${kind}:${key}`;

/**
 * The controls only the page sees, which no view, command, or action observes, by id: lowercase and dotted, `<part>.<what>`.
 * A component tags each with `activityControl(id)` from `web/activity.ts`; `area` groups them in Settings › Activity.
 */
export const CONTROLS = [
	{ id: "get-started.dismiss", label: "Get started dismissed on this computer", area: "Get started" },
	{ id: "get-started.refresh", label: "Get started checked again", area: "Get started" },
	{ id: "get-started.install-kit", label: "Get started starter kit installation", area: "Get started" },
	{ id: "get-started.open-kit", label: "Get started sent from pstack to the starter kit", area: "Get started" },
	{ id: "get-started.copy-command", label: "Get started command copied", area: "Get started" },
	{ id: "get-started.install-gh", label: "Get started GitHub CLI installation link", area: "Get started" },
	{ id: "get-started.next", label: "Get started step continued", area: "Get started" },
	{ id: "get-started.back", label: "Get started step back", area: "Get started" },
	{ id: "get-started.skip", label: "Get started step skipped", area: "Get started" },
	{ id: "get-started.step", label: "Get started step picked from its list", area: "Get started" },
	{ id: "get-started.suggestion", label: "Get started first-session suggestion", area: "Get started" },
	{ id: "get-started.close", label: "Get started closed into its bubble", area: "Get started" },
	{ id: "get-started.bubble", label: "Get started reopened from its bubble", area: "Get started" },
	{ id: "trajectory.toggle", label: "Trajectory toggle", area: "Panes" },
	{ id: "trajectory.turn", label: "Trajectory turn, folded or unfolded", area: "Panes" },
	{ id: "trajectory.step", label: "Trajectory step, folded or unfolded", area: "Panes" },
	{ id: "prompt-history.jump", label: "Chat history prompt", area: "Transcript" },
	{ id: "transcript.activity-group", label: "Tool calls group, folded or unfolded", area: "Transcript" },
	{ id: "transcript.scroll-to-bottom", label: "Scroll-to-bottom arrow", area: "Transcript" },
	{ id: "transcript.artifact-open", label: "Artifact card Open", area: "Transcript" },
	{ id: "transcript.ask-unfold", label: "Unfold an answered question", area: "Transcript" },
	{ id: "transcript.subagents", label: "Overview's Subagents section, folded or unfolded", area: "Right sidebar" },
	{ id: "overview.jobs.fold", label: "Overview Jobs section, folded or unfolded", area: "Right sidebar" },
	{ id: "overview.job", label: "Overview job, its output unfolded or folded", area: "Right sidebar" },
	{ id: "find-bar.step", label: "Find bar's previous or next match, in a conversation or a pull request", area: "Transcript" },
	{ id: "find-bar.close", label: "Find bar closed, in a conversation or a pull request", area: "Transcript" },
	{ id: "media-viewer.open", label: "Image opened large", area: "Transcript" },
	{ id: "media-viewer.step", label: "Image viewer previous or next", area: "Transcript" },
	{ id: "media-viewer.new-tab", label: "Image viewer, open in a new tab", area: "Transcript" },
	{ id: "viewer.zoom", label: "Image or diagram viewer, zoom in, out, or fit", area: "Transcript" },
	{ id: "file-dialog.open", label: "File path in agent text", area: "Transcript" },
	{ id: "file-dialog.source", label: "File dialog, source or rendered", area: "Transcript" },
	{ id: "file-dialog.copy-path", label: "File dialog, copy the path", area: "Transcript" },
	{ id: "file-dialog.open-attached", label: "Attached file chip above a prompt", area: "Transcript" },
	{ id: "file-dialog.copy-text", label: "Attached file dialog, copy the text", area: "Transcript" },
	{ id: "composer.directory", label: "Directory picker", area: "Composer" },
	{ id: "composer.branch", label: "Branch picker", area: "Composer" },
	{ id: "composer.model", label: "Model and effort menu", area: "Composer" },
	{ id: "composer.context-ring", label: "Context ring", area: "Composer" },
	{ id: "composer.advisor", label: "Advisor switch", area: "Composer" },
	{ id: "composer.extra-usage", label: "Extra usage switch", area: "Composer" },
	{ id: "header.playground-start", label: "Playground link, its stopped server started again", area: "Header" },
	{ id: "header.goal", label: "Session goal", area: "Header" },
	{ id: "completion.pick", label: "Slash or mention menu pick", area: "Composer" },
	{ id: "composer-suggestions.pick", label: "Suggested prompt", area: "Composer" },
	{ id: "composer-queue.send-now", label: "Queued message, send now", area: "Composer" },
	{ id: "composer-queue.edit", label: "Queued message, edit", area: "Composer" },
	{ id: "composer-queue.remove", label: "Queued message, remove", area: "Composer" },
	{ id: "pinned-comments.list", label: "Pinned comments listed", area: "Composer" },
	{ id: "pinned-comments.add", label: "Pinned comment added", area: "Right sidebar" },
	{ id: "pinned-comments.remove", label: "Pinned comment removed", area: "Right sidebar" },
	{ id: "changes-card.files.fold", label: "Overview Files section, folded or unfolded", area: "Right sidebar" },
	{ id: "changes-card.images.fold", label: "Overview Images section, folded or unfolded", area: "Right sidebar" },
	{ id: "changes-card.file", label: "Overview file", area: "Right sidebar" },
	{ id: "changes-card.review", label: "Overview Review changes, opening the changes at the first file", area: "Right sidebar" },
	{ id: "changes-card.image.select", label: "Overview image selected", area: "Right sidebar" },
	{ id: "changes-card.image.clear", label: "Overview image selection cleared", area: "Right sidebar" },
	{ id: "changes-card.image.to-pull-request", label: "Overview images, pull request menu", area: "Right sidebar" },
	{ id: "changes-card.sources.fold", label: "Overview Sources section, folded or unfolded", area: "Right sidebar" },
	{ id: "changes-card.source", label: "Overview source opened", area: "Right sidebar" },
	{ id: "changes-dialog.scope.all", label: "Session changes, All changes tab", area: "Changes" },
	{ id: "changes-dialog.scope.session", label: "Session changes, This session tab", area: "Changes" },
	{ id: "changes-dialog.refresh", label: "Session changes, read again", area: "Changes" },
	{ id: "sidebar.left.toggle", label: "Left sidebar toggle", area: "Sidebar" },
	{ id: "sidebar.right.toggle", label: "Right sidebar toggle", area: "Sidebar" },
	{ id: "sidebar.workspace", label: "Sidebar workspace picker", area: "Sidebar" },
	{ id: "sidebar.view.sessions", label: "Sidebar Sessions tab, which shows the page list and the sessions", area: "Sidebar" },
	{ id: "sidebar.command-menu", label: "Command menu button", area: "Sidebar" },
	{ id: "routines.delete", label: "Routine Delete, before it is confirmed", area: "Routines" },
	{ id: "routines.new", label: "New routine", area: "Routines" },
	{ id: "routines.filter", label: "Routines filter menu", area: "Routines" },
	{ id: "routines.filter.workspace", label: "Routines filter by Workspace", area: "Routines" },
	{ id: "routines.filter.clear", label: "Remove the Routines Workspace filter", area: "Routines" },
	{ id: "routines.run", label: "Routine run, picked on its strip", area: "Routines" },
	{ id: "routines.webhook-copy", label: "Routine webhook address copied", area: "Routines" },
	{ id: "routines.webhook-regenerate", label: "Routine webhook address regenerated", area: "Routines" },
	{ id: "header.back", label: "Back button", area: "Header" },
	{ id: "header.forward", label: "Forward button", area: "Header" },
	{ id: "header.settings", label: "Settings button", area: "Header" },
	{ id: "header.whats-new", label: "What's new button", area: "Header" },
	{ id: "notices.open", label: "Notification bell", area: "Notifications" },
	{ id: "notices.view", label: "Notifications view tab", area: "Notifications" },
	{ id: "notices.filter", label: "Notifications filter menu", area: "Notifications" },
	{ id: "notices.filter.source", label: "Filter notifications by source", area: "Notifications" },
	{ id: "notices.filter.received", label: "Filter notifications by date received", area: "Notifications" },
	{ id: "notices.filter.clear", label: "Remove a notifications filter", area: "Notifications" },
	{ id: "notices.display", label: "Notifications display menu", area: "Notifications" },
	{ id: "notices.display.grouping", label: "Notifications grouping", area: "Notifications" },
	{ id: "notices.search", label: "Search notifications", area: "Notifications" },
	{ id: "notices.read-all", label: "Notifications, mark all as read", area: "Notifications" },
	{ id: "notices.clear-all", label: "Notifications, clear all", area: "Notifications" },
	{ id: "notices.item", label: "Notification", area: "Notifications" },
	{ id: "notices.update", label: "Notification Update button", area: "Notifications" },
	{ id: "notices.clear", label: "Notification cleared", area: "Notifications" },
	{ id: "session-details.tab.overview", label: "Session details Overview tab", area: "Right sidebar" },
	{ id: "session-details.tab.pull-requests", label: "Session details PRs tab", area: "Right sidebar" },
	{ id: "session-details.tab.diffs", label: "Session details Diffs tab", area: "Right sidebar" },
	{ id: "session-details.tab.browser", label: "Session details Browser tab", area: "Right sidebar" },
	{ id: "session-details.tab.artifacts", label: "Session details Artifacts tab", area: "Right sidebar" },
	{ id: "session-details.tab.review", label: "Session details Review tab", area: "Right sidebar" },
	{ id: "review.change", label: "Review tab change picked", area: "Right sidebar" },
	{ id: "review.tweak", label: "Review tab Add to composer", area: "Right sidebar" },
	{ id: "review.revert", label: "Review tab Ask to revert", area: "Right sidebar" },
	{ id: "session-details.tab.linear", label: "Session details Linear tab", area: "Right sidebar" },
	{ id: "linear.issue", label: "Linear tab linked issue picked", area: "Right sidebar" },
	{ id: "linear.open", label: "Linear tab issue opened by id or link", area: "Right sidebar" },
	{ id: "session-details.tab.subagent", label: "Session details Subagent tab", area: "Right sidebar" },
	{ id: "details.tab.add", label: "Details sidebar + menu, which opens a tab", area: "Right sidebar" },
	{ id: "details.tab.close", label: "Details sidebar tab closed", area: "Right sidebar" },
	{ id: "details.menu.subagent", label: "Details sidebar + menu subagent opened", area: "Right sidebar" },
	{ id: "details.menu.new-terminal", label: "Details sidebar + menu New terminal", area: "Right sidebar" },
	{ id: "artifacts.artifact", label: "Artifacts tab artifact picked", area: "Artifacts" },
	{ id: "artifacts.version", label: "Artifacts version picked", area: "Artifacts" },
	{ id: "artifacts.latest", label: "Artifacts Go to latest", area: "Artifacts" },
	{ id: "artifacts.rendered", label: "Artifacts Preview view", area: "Artifacts" },
	{ id: "artifacts.source", label: "Artifacts Source view", area: "Artifacts" },
	{ id: "artifacts.copy", label: "Artifacts Copy", area: "Artifacts" },
	{ id: "artifacts.download", label: "Artifacts Download", area: "Artifacts" },
	{ id: "artifacts.open-in-browser", label: "Artifacts Open in browser", area: "Artifacts" },
	{ id: "browser.back", label: "Browser back", area: "Browser" },
	{ id: "browser.forward", label: "Browser forward", area: "Browser" },
	{ id: "browser.reload", label: "Browser reload", area: "Browser" },
	{ id: "browser.server", label: "Browser dev server menu", area: "Browser" },
	{ id: "browser.start-server", label: "Browser Start dev server", area: "Browser" },
	{ id: "browser.stop-server", label: "Browser Stop dev server", area: "Browser" },
	{ id: "browser.select-element", label: "Browser Pick in the app", area: "Browser" },
	{ id: "browser.screenshot", label: "Browser Screenshot", area: "Browser" },
	{ id: "browser.review-visuals", label: "Browser Review visuals", area: "Browser" },
	{ id: "browser.screen-size", label: "Browser Screen size menu", area: "Browser" },
	{ id: "browser.rotate", label: "Browser Screen size Rotate", area: "Browser" },
	{ id: "browser.pick.select", label: "Browser pick mode Select", area: "Browser" },
	{ id: "browser.pick.region", label: "Browser pick mode Region", area: "Browser" },
	{ id: "browser.pick.draw", label: "Browser pick mode Draw", area: "Browser" },
	{ id: "browser.pick.erase", label: "Browser pick mode Erase", area: "Browser" },
	{ id: "browser.annotation.attach", label: "Browser annotation Attach", area: "Browser" },
	{ id: "browser.maximize", label: "Browser Maximize", area: "Browser" },
	{ id: "browser.open-in-browser", label: "Browser Open in default browser", area: "Browser" },
	{ id: "browser.tab", label: "Browser tab", area: "Browser" },
	{ id: "browser.canvas", label: "Browser Canvas", area: "Browser" },
	{ id: "canvas.close", label: "Canvas Close", area: "Canvas" },
	{ id: "canvas.mode.select", label: "Canvas mode Select", area: "Canvas" },
	{ id: "canvas.mode.interact", label: "Canvas mode Interact", area: "Canvas" },
	{ id: "canvas.mode.hand", label: "Canvas mode Hand", area: "Canvas" },
	{ id: "canvas.add-frame", label: "Canvas Add frame menu", area: "Canvas" },
	{ id: "canvas.remove-frame", label: "Canvas Remove frame", area: "Canvas" },
	{ id: "canvas.zoom-in", label: "Canvas Zoom in", area: "Canvas" },
	{ id: "canvas.zoom-out", label: "Canvas Zoom out", area: "Canvas" },
	{ id: "canvas.zoom-fit", label: "Canvas Zoom to fit", area: "Canvas" },
	{ id: "canvas.undo", label: "Canvas Undo", area: "Canvas" },
	{ id: "canvas.redo", label: "Canvas Redo", area: "Canvas" },
	{ id: "canvas.only-here", label: "Canvas inspector Only at this size", area: "Canvas" },
	{ id: "canvas.field", label: "Canvas inspector field", area: "Canvas" },
	{ id: "canvas.reset-field", label: "Canvas inspector field Reset", area: "Canvas" },
	{ id: "canvas.remove-change", label: "Canvas change Remove", area: "Canvas" },
	{ id: "canvas.check", label: "Canvas Check source", area: "Canvas" },
	{ id: "canvas.apply", label: "Canvas Apply", area: "Canvas" },
	{ id: "browser.studio", label: "Browser Studio", area: "Browser" },
	{ id: "studio.close", label: "Studio Close", area: "Studio" },
	{ id: "studio.capture", label: "Studio Capture", area: "Studio" },
	{ id: "studio.send", label: "Studio Send to session", area: "Studio" },
	{ id: "studio.frame", label: "Studio frame", area: "Studio" },
	{ id: "studio.frame-menu", label: "Studio frame menu", area: "Studio" },
	{ id: "studio.frame-rename", label: "Studio frame Rename", area: "Studio" },
	{ id: "studio.frame-name", label: "Studio frame name", area: "Studio" },
	{ id: "studio.frame-delete", label: "Studio frame Delete", area: "Studio" },
	{ id: "studio.five-takes", label: "Studio Five takes", area: "Studio" },
	{ id: "studio.improve", label: "Studio Duplicate and improve", area: "Studio" },
	{ id: "studio.original", label: "Studio Original", area: "Studio" },
	{ id: "studio.wipe", label: "Studio original wipe", area: "Studio" },
	{ id: "studio.take", label: "Studio filmstrip item", area: "Studio" },
	{ id: "studio.session", label: "Studio See the session", area: "Studio" },
	{ id: "studio.keep", label: "Studio Keep", area: "Studio" },
	{ id: "studio.drop", label: "Studio Drop", area: "Studio" },
	{ id: "studio.ask", label: "Studio Ask for a change", area: "Studio" },
	{ id: "studio.style", label: "Studio style guide", area: "Studio" },
	{ id: "studio.style.save", label: "Studio style guide Save", area: "Studio" },
	{ id: "studio.panel", label: "Studio side panel tab", area: "Studio" },
	{ id: "studio.nitpick", label: "Studio Nitpick", area: "Studio" },
	{ id: "studio.nitpick.preview", label: "Studio nitpick Preview", area: "Studio" },
	{ id: "studio.nitpick.accept", label: "Studio nitpick Accept", area: "Studio" },
	{ id: "studio.nitpick.dismiss", label: "Studio nitpick Dismiss", area: "Studio" },
	{ id: "studio.nitpick.undo", label: "Studio nitpick Undo", area: "Studio" },
	{ id: "studio.nitpick.restore", label: "Studio nitpick Restore", area: "Studio" },
	{ id: "studio.nitpick.accept-all", label: "Studio nitpicks Accept all", area: "Studio" },
	{ id: "studio.nitpick.undo-all", label: "Studio nitpicks Undo all", area: "Studio" },
	{ id: "studio.point", label: "Studio Point", area: "Studio" },
	{ id: "studio.point-clear", label: "Studio Point clear", area: "Studio" },
	{ id: "pr-details.tab.summary", label: "Pull request Summary tab", area: "Pull requests" },
	{ id: "pr-details.tab.timeline", label: "Pull request Timeline tab", area: "Pull requests" },
	{ id: "pr-details.tab.code", label: "Pull request Code tab", area: "Pull requests" },
	{ id: "pr-details.tab.ci", label: "Pull request CI tab", area: "Pull requests" },
	{ id: "pr-details.tab.comments", label: "Pull request Comments tab", area: "Pull requests" },
	{ id: "pr-details.tab.review", label: "Pull request Review draft tab", area: "Pull requests" },
	{ id: "pr-details.checkout", label: "Check out menu", area: "Pull requests" },
	{ id: "pull-requests.repositories", label: "Repositories menu", area: "Pull requests" },
	{ id: "pull-requests.repository.toggle", label: "Show repository switch", area: "Pull requests" },
	{ id: "pull-requests.repository.move", label: "Move repository", area: "Pull requests" },
	{ id: "pull-requests.repository.keep-rebased", label: "Keep rebased switch", area: "Pull requests" },
	{ id: "pull-requests.repository.keep-rebased-mode", label: "Keep rebased pull requests menu", area: "Pull requests" },
	{ id: "pull-requests.repositories.show-all", label: "Show all repositories", area: "Pull requests" },
	{ id: "pull-requests.view", label: "Pull requests view tab", area: "Pull requests" },
	{ id: "pull-requests.filter", label: "Filter menu", area: "Pull requests" },
	{ id: "pull-requests.filter.section", label: "Filter by section", area: "Pull requests" },
	{ id: "pull-requests.filter.repository", label: "Filter by repository", area: "Pull requests" },
	{ id: "pull-requests.filter.author", label: "Filter by author", area: "Pull requests" },
	{ id: "pull-requests.filter.label", label: "Filter by label", area: "Pull requests" },
	{ id: "pull-requests.filter.created", label: "Filter by creation date", area: "Pull requests" },
	{ id: "pull-requests.filter.updated", label: "Filter by last update", area: "Pull requests" },
	{ id: "pull-requests.filter.clear", label: "Remove a filter", area: "Pull requests" },
	{ id: "pull-requests.display", label: "Display menu", area: "Pull requests" },
	{ id: "pull-requests.display.grouping", label: "Grouping", area: "Pull requests" },
	{ id: "pull-requests.display.empty", label: "Show empty sections", area: "Pull requests" },
	{ id: "pull-requests.search", label: "Search pull requests", area: "Pull requests" },
	{ id: "pull-requests.new", label: "New pull request", area: "Pull requests" },
	{ id: "pull-requests.new.start", label: "Start the new pull request", area: "Pull requests" },
	{ id: "pull-requests.merge-ready", label: "Merge ready pull requests", area: "Pull requests" },
	{ id: "pull-requests.rebase", label: "Rebase one pull request on its base", area: "Pull requests" },
	{ id: "pull-requests.rebase-behind", label: "Rebase pull requests behind", area: "Pull requests" },
	{ id: "pull-requests.merge-when-approved", label: "Merge when approved switch", area: "Pull requests" },
	{ id: "pull-requests.ask-again", label: "Ask again for a withdrawn approval", area: "Pull requests" },
	{ id: "inbox.filter", label: "Inbox filter menu", area: "Inbox" },
	{ id: "inbox.filter.kind", label: "Inbox filter by type", area: "Inbox" },
	{ id: "inbox.filter.status", label: "Inbox filter by status", area: "Inbox" },
	{ id: "inbox.filter.repository", label: "Inbox filter by repository", area: "Inbox" },
	{ id: "inbox.filter.read", label: "Inbox filter by read state", area: "Inbox" },
	{ id: "inbox.filter.clear", label: "Remove an Inbox filter", area: "Inbox" },
	{ id: "inbox.display", label: "Inbox display menu", area: "Inbox" },
	{ id: "inbox.display.snoozed", label: "Inbox show snoozed switch", area: "Inbox" },
	{ id: "inbox.display.unread-first", label: "Inbox show unread first switch", area: "Inbox" },
	{ id: "inbox.open", label: "Inbox item opened", area: "Inbox" },
	{ id: "inbox.done", label: "Inbox item done", area: "Inbox" },
	{ id: "inbox.snooze", label: "Inbox item snoozed", area: "Inbox" },
	{ id: "inbox.archive", label: "Inbox session archived", area: "Inbox" },
	{ id: "inbox.resume", label: "Inbox session resumed", area: "Inbox" },
	{ id: "inbox.move", label: "Inbox pull request move started", area: "Inbox" },
	{ id: "inbox.approve", label: "Inbox pull request approved", area: "Inbox" },
	{ id: "inbox.merge", label: "Inbox pull request merge", area: "Inbox" },
	{ id: "inbox.clear-program", label: "Inbox program status cleared", area: "Inbox" },
	{ id: "board.open", label: "Board card opened", area: "Board" },
	{ id: "storage.stop", label: "Stop after this step", area: "Settings" },
] as const satisfies readonly { id: string; label: string; area: string }[];

export type ControlId = (typeof CONTROLS)[number]["id"];

/** The most events one `activity` message carries. */
export const MAX_ACTIVITY_BATCH = 500;

/** One stored event: page load `client`'s `seq`th. */
export interface ActivityRow extends ActivityEvent {
	client: string;
	seq: number;
}

/** One feature's use over the range. */
export interface ActivityUse {
	kind: ActivityKind;
	key: string;
	count: number;
	/** Distinct local days it was used on. */
	days: number;
	lastAt: number;
	/** For commands, how many ran by key and from the palette; zero otherwise. */
	keyboard: number;
	palette: number;
}

/** One local day's foreground time, visits, and actions. */
export interface ActivityDay {
	/** `YYYY-MM-DD` in the server's time zone. */
	day: string;
	activeMs: number;
	/** Runs of events with no gap of 30 minutes or more. */
	visits: number;
	actions: number;
}

/** A feature's last use, whatever the range. */
export interface ActivityLastUse {
	kind: ActivityKind;
	key: string;
	at: number;
}

/** What `foldActivity` answers over the range's rows. */
export interface ActivityFold {
	uses: ActivityUse[];
	/** Moves from one view to the next within one page load, most first. */
	transitions: { from: string; to: string; count: number }[];
	/** Foreground time per view, most first. */
	dwell: { view: string; ms: number }[];
	days: ActivityDay[];
}

/** `GET /api/activity?range=`. */
export interface ActivityRead extends ActivityFold {
	range: AnalyticsRange;
	/** Every feature's last use, whatever the range, so a feature unused in range still shows when it was last used. */
	lastUsed: ActivityLastUse[];
	/** Every `PUT` route key, for the inventory. */
	serverActions: string[];
}

/** A kept {@link ActivityRead}, or `null` for one an older version kept. */
export const decodeActivity = decoder(
	fields<ActivityRead>({
		range: oneOf(ANALYTICS_RANGES),
		uses: arrayOf(fields<ActivityUse>({ kind: isKind, key: isString, count: isNumber, days: isNumber, lastAt: isNumber, keyboard: isNumber, palette: isNumber })),
		lastUsed: arrayOf(fields<ActivityLastUse>({ kind: isKind, key: isString, at: isNumber })),
		transitions: arrayOf(fields<ActivityFold["transitions"][number]>({ from: isString, to: isString, count: isNumber })),
		dwell: arrayOf(fields<ActivityFold["dwell"][number]>({ view: isString, ms: isNumber })),
		days: arrayOf(fields<ActivityDay>({ day: isString, activeMs: isNumber, visits: isNumber, actions: isNumber })),
		serverActions: arrayOf(isString),
	}),
);

/**
 * Which socket messages are the user's actions, recorded as `action` with the message's `t` as key. A message the page
 * sends on its own, such as `watch`, `read`, a notice marked seen, or `activity` itself, is not one.
 */
export const ACTION_MESSAGES: Record<ClientMsg["t"], boolean> = {
	watch: false,
	resync: false,
	prompt: true,
	dequeue: true,
	promote: true,
	interrupt: true,
	flush: true,
	"edit-prompt": true,
	complete: false,
	end: true,
	read: false,
	"clear-program-status": true,
	start: true,
	"resume-all": true,
	"move-to-past": true,
	"rename-session": true,
	"list-models": false,
	"set-model": true,
	"set-thinking": true,
	"set-fast": true,
	context: true,
	"set-auto-compaction": true,
	"set-advisor": true,
	goal: true,
	answer: true,
	"cancel-agent": true,
	"module-change": true,
	routine: true,
	schedule: true,
	preference: true,
	"review-draft": true,
	notice: false,
	"dictation-start": true,
	"dictation-stop": true,
	"dictation-discard": true,
	activity: false,
};
