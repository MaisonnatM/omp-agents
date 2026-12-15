import { type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { isTypingTarget } from "../src/shared/desktop-bridge";
import { commandKey, record } from "./activity";
import { isWebModuleId, MODULE_LIST, type ModuleShortcutId, moduleOf, type WebModuleId } from "./modules";
import { SIDEBAR_TABS, type SidebarTab } from "./routing";

export type ShortcutId =
	| "interrupt"
	| "steer"
	| "deliverSteer"
	| "dequeue"
	| "dictate"
	| "switcher"
	| "newSession"
	| "sessionSearch"
	| "find"
	| "openPullRequest"
	| "setGoal"
	| "previousSession"
	| "nextSession"
	| "nextWaiting"
	| "jumpToSession"
	| "sessionsNext"
	| "sessionsPrevious"
	| "model"
	| "directory"
	| "thinking"
	| "tools"
	| "hideTools"
	| "hideThinking"
	| "sessionsSidebar"
	| "detailsSidebar"
	| "maximizePane"
	| "attachFiles"
	| "reviewChanges"
	| "settings"
	| "settingsSearch"
	| "saveEdit"
	| "getStarted"
	| "back"
	| "forward"
	| "help"
	| "restore"
	| "browserRestore"
	| "browserPickSelect"
	| "browserPickRegion"
	| "browserPickDraw"
	| "browserPickErase"
	| "canvasClose"
	| "canvasSelect"
	| "canvasInteract"
	| "canvasHand"
	| "canvasUndo"
	| "canvasRedo"
	| "studioClose"
	| "studioPrevious"
	| "studioNext"
	| "studioKeep"
	| "studioDrop"
	| "studioOriginal"
	| "focusComposer"
	| "inbox"
	| "board"
	| "pull-requests"
	| "routines"
	| "sessions"
	| "workspace"
	| "notifications"
	| "nextPullRequest"
	| "previousPullRequest"
	| "pullRequestOnGitHub"
	| "pullRequestActions"
	| "giveToAgent"
	| "copyPullRequestNumber"
	| "copyPullRequestLink"
	| "pullRequestTab"
	| "commentOnPullRequest"
	| "rebaseBehindPullRequests"
	| "mergeReadyPullRequests"
	| "nextChangedFile"
	| "previousChangedFile"
	| "moveUp"
	| "moveDown"
	| "detailsOverview"
	| "detailsBrowser"
	| "detailsDiffs"
	| "detailsPullRequests"
	| "detailsArtifacts"
	| "detailsReview"
	| "detailsLinear"
	| "detailsAddTab"
	| "newTerminal"
	| "olderArtifactVersion"
	| "newerArtifactVersion"
	| "answer"
	| "privateSession"
	| "sendLater"
	| "compactContext"
	| "routinesNext"
	| "routinesPrevious"
	| "routinesRunNow"
	| "routinesNew"
	| "routinesClose"
	| "inboxNext"
	| "inboxPrevious"
	| "inboxDone"
	| "inboxSnooze"
	| "previousTurn"
	| "nextTurn"
	| "scrollToEnd"
	| "promptHistory"
	| "trajectory"
	| ModuleShortcutId;

/**
 * Where a binding fires. `composer`: from the composer's text field, before any page-wide binding sees the key.
 * `outside-fields`: only while no text field has focus, because the key types text. `anywhere`: even while typing, so
 * only ⌘/Ctrl and Alt chords, and an Esc that nothing nearer took, belong there.
 */
export type Scope = "composer" | "outside-fields" | "anywhere";

/**
 * A key plus the modifiers it needs. `mod` is ⌘ on macOS and Ctrl elsewhere, as web apps bind it; `ctrl` is Ctrl on
 * every platform, as editors bind their terminal.
 */
export interface Chord {
	/** A lowercase letter, a printable symbol, or a `KeyboardEvent.key` name such as `Escape`. */
	key: string;
	mod?: true;
	ctrl?: true;
	alt?: true;
	/** macOS only: elsewhere Ctrl+Alt is already `mod` with `alt`. */
	mac?: true;
	/** For letters, digits, the comma, and named keys only: which other symbols need Shift depends on the layout. */
	shift?: true;
}

/** A chord, or G then a key, as GitHub and Gmail go to a page. Both keys of a pair type text, so pairs work only outside text fields. */
export type Binding = { chord: Chord; scope: Scope } | { goTo: string };

/** A binding for each of 1 to 9 with `modifiers` held, in order, so a handler's key is the digit less one. */
const digitKeys = (modifiers: Omit<Chord, "key">, scope: Scope): Binding[] =>
	["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((key): Binding => ({ chord: { key, ...modifiers }, scope }));

/** A category of Settings › Keyboard: the core's, a tab's, or Changes. */
export type ShortcutCategory = "general" | "sessions" | SidebarTab | "changes";

export interface Shortcut {
	id: ShortcutId;
	/** The category Settings › Keyboard lists it under. */
	category: ShortcutCategory;
	label: string;
	keys: readonly Binding[];
	/** What the command palette lists the shortcut as, for the page-wide actions it runs: `Go to pull requests`. */
	command?: string;
}

/** The go-to shortcuts of the core's tabs, each under its tab's id. */
const TAB_GO_TO = {
	inbox: { label: "Go to the Inbox", command: "Go to inbox", keys: [{ goTo: "i" }] },
	board: { label: "Go to the Board", command: "Go to board", keys: [{ goTo: "b" }] },
	"pull-requests": { label: "Go to Pull requests", command: "Go to pull requests", keys: [] },
	routines: { label: "Go to Routines", command: "Go to routines", keys: [{ goTo: "t" }] },
} satisfies { [T in Exclude<SidebarTab, WebModuleId>]: Pick<Shortcut, "label" | "command" | "keys"> };

/**
 * Every dashboard shortcut, in the order a key tries them: every binding the key listeners match, and the commands the
 * palette lists. Settings › Keyboard shows each shortcut that has a key, by category.
 */
export const SHORTCUTS: readonly Shortcut[] = [
	{ id: "interrupt", category: "sessions", label: "Stop the running turn", keys: [{ chord: { key: ".", mod: true }, scope: "composer" }] },
	{
		id: "steer",
		category: "sessions",
		label: "Send now, steering the running turn (Enter queues a follow-up)",
		keys: [{ chord: { key: "Enter", mod: true }, scope: "composer" }],
	},
	{
		id: "deliverSteer",
		category: "sessions",
		label: "Deliver the queued steer now (on the empty composer)",
		keys: [{ chord: { key: "Enter", mod: true }, scope: "composer" }],
	},
	{ id: "dequeue", category: "sessions", label: "Move the last queued message back into the empty composer", keys: [{ chord: { key: "ArrowUp" }, scope: "composer" }] },
	{ id: "dictate", category: "sessions", label: "Dictate a prompt, or stop dictating", keys: [{ chord: { key: "m", alt: true }, scope: "composer" }] },
	{ id: "attachFiles", category: "sessions", label: "Attach files to the prompt", keys: [{ chord: { key: "/", mod: true }, scope: "composer" }] },
	{ id: "switcher", category: "general", label: "Open the command menu", keys: [{ chord: { key: "k", mod: true }, scope: "anywhere" }] },
	{ id: "getStarted", category: "general", label: "Open Get started, the step-by-step setup", command: "Get started", keys: [] },
	{
		id: "newSession",
		category: "sessions",
		label: "Start a new session",
		command: "New conversation",
		keys: [
			{ chord: { key: "n", mod: true }, scope: "anywhere" },
			{ chord: { key: "o", mod: true, shift: true }, scope: "anywhere" },
			{ chord: { key: "s" }, scope: "outside-fields" },
		],
	},
	{ id: "sessionSearch", category: "sessions", label: "Search the sidebar's sessions", keys: [{ chord: { key: "f", mod: true, shift: true }, scope: "anywhere" }] },
	{ id: "find", category: "general", label: "Find text in the focused conversation, or in the pull request the page shows", command: "Find text", keys: [{ chord: { key: "f", mod: true }, scope: "anywhere" }] },
	// Control+Option, not Option, which moves the caret by paragraph in a text field; macOS only, as Ctrl+Alt elsewhere steps through sessions.
	{ id: "previousTurn", category: "sessions", label: "Scroll the focused conversation to the previous turn's prompt", command: "Previous turn", keys: [{ chord: { key: "ArrowUp", ctrl: true, alt: true, mac: true }, scope: "anywhere" }] },
	{ id: "nextTurn", category: "sessions", label: "Scroll the focused conversation to the next turn's prompt", command: "Next turn", keys: [{ chord: { key: "ArrowDown", ctrl: true, alt: true, mac: true }, scope: "anywhere" }] },
	{ id: "scrollToEnd", category: "sessions", label: "Jump to the focused conversation's latest message", command: "Jump to latest", keys: [] },
	{ id: "promptHistory", category: "sessions", label: "Open or close the focused conversation's chat history, a filterable list of your prompts", command: "Jump to a prompt", keys: [{ chord: { key: "h", alt: true }, scope: "anywhere" }] },
	{ id: "trajectory", category: "sessions", label: "Switch the focused pane between the transcript and the trajectory", command: "Show trajectory or transcript", keys: [] },
	{ id: "openPullRequest", category: "sessions", label: "Review, push, and open a pull request for the focused session's branch", command: "Open pull request", keys: [] },
	{ id: "setGoal", category: "sessions", label: "Set or edit the focused session's objective and token budget", command: "Set or edit goal", keys: [] },
	{
		id: "previousSession",
		category: "sessions",
		label: "Open the previous session in the sidebar",
		command: "Open previous session",
		keys: [{ chord: { key: "ArrowUp", mod: true, alt: true }, scope: "anywhere" }],
	},
	{
		id: "nextSession",
		category: "sessions",
		label: "Open the next session in the sidebar",
		command: "Open next session",
		keys: [{ chord: { key: "ArrowDown", mod: true, alt: true }, scope: "anywhere" }],
	},
	{
		id: "nextWaiting",
		category: "sessions",
		label: "Open the next session in the sidebar that waits on you",
		command: "Open next session waiting on you",
		keys: [{ chord: { key: "j", mod: true }, scope: "anywhere" }],
	},
	{ id: "jumpToSession", category: "sessions", label: "Open the sidebar's session 1–9", keys: digitKeys({ alt: true }, "anywhere") },
	{
		id: "sessionsNext",
		category: "sessions",
		label: "Sessions: open the next session in the sidebar",
		keys: [
			{ chord: { key: "ArrowDown" }, scope: "outside-fields" },
			{ chord: { key: "j" }, scope: "outside-fields" },
		],
	},
	{
		id: "sessionsPrevious",
		category: "sessions",
		label: "Sessions: open the previous session in the sidebar",
		keys: [
			{ chord: { key: "ArrowUp" }, scope: "outside-fields" },
			{ chord: { key: "k" }, scope: "outside-fields" },
		],
	},
	{ id: "model", category: "sessions", label: "Choose the session's model", command: "Choose model", keys: [{ chord: { key: "/", mod: true, alt: true }, scope: "anywhere" }] },
	{ id: "directory", category: "sessions", label: "Choose the session's working directory", command: "Choose directory", keys: [{ chord: { key: "p", mod: true, alt: true }, scope: "anywhere" }] },
	{ id: "privateSession", category: "sessions", label: "Make the new session draft private", command: "Make new session private", keys: [] },
	{ id: "sendLater", category: "sessions", label: "Send the composer's message later", command: "Send later", keys: [] },
	{ id: "compactContext", category: "sessions", label: "Compact the focused session's context", command: "Compact context", keys: [] },
	{ id: "thinking", category: "sessions", label: "Cycle the thinking level", keys: [{ chord: { key: "Tab", shift: true }, scope: "composer" }] },
	{ id: "tools", category: "sessions", label: "Expand or collapse tool calls", command: "Toggle tool calls", keys: [{ chord: { key: "e", mod: true }, scope: "anywhere" }] },
	{
		id: "hideTools",
		category: "sessions",
		label: "Show or hide tool calls",
		command: "Show or hide tool calls",
		keys: [{ chord: { key: "e", mod: true, shift: true }, scope: "anywhere" }],
	},
	{
		id: "hideThinking",
		category: "sessions",
		label: "Show or hide thinking",
		command: "Show or hide thinking",
		keys: [{ chord: { key: "t", alt: true }, scope: "anywhere" }],
	},
	{
		id: "sessionsSidebar",
		category: "general",
		label: "Show or hide the sessions sidebar, on the left",
		command: "Toggle sessions sidebar",
		keys: [{ chord: { key: "b", mod: true }, scope: "anywhere" }],
	},
	{
		id: "detailsSidebar",
		category: "sessions",
		label: "Show or hide the session's details sidebar, on the right",
		command: "Toggle details sidebar",
		keys: [{ chord: { key: "b", mod: true, shift: true }, scope: "anywhere" }],
	},
	{
		id: "detailsOverview",
		category: "sessions",
		label: "Show the details sidebar's Overview tab",
		command: "Show Overview",
		keys: [{ chord: { key: "g", mod: true, shift: true }, scope: "anywhere" }],
	},
	{ id: "detailsDiffs", category: "sessions", label: "Show the details sidebar's Diffs tab", command: "Show Diffs", keys: [] },
	{ id: "detailsPullRequests", category: "sessions", label: "Show the details sidebar's PRs tab", command: "Show the session's pull requests", keys: [] },
	{ id: "detailsArtifacts", category: "sessions", label: "Show the details sidebar's Artifacts tab", command: "Show Artifacts", keys: [] },
	{ id: "detailsReview", category: "sessions", label: "Show the details sidebar's Review tab", command: "Show Review", keys: [] },
	{ id: "detailsLinear", category: "sessions", label: "Show the details sidebar's Linear tab", command: "Show Linear issue", keys: [] },
	{
		id: "detailsAddTab",
		category: "sessions",
		label: "Open the details sidebar's + menu, to open a tab",
		command: "Open a details tab",
		keys: [{ chord: { key: "t", mod: true, alt: true }, scope: "anywhere" }],
	},
	{ id: "newTerminal", category: "sessions", label: "Open the terminal panel on a new shell", command: "New terminal", keys: [] },
	{ id: "olderArtifactVersion", category: "sessions", label: "Artifacts: show the older version", keys: [{ chord: { key: "[" }, scope: "outside-fields" }] },
	{ id: "newerArtifactVersion", category: "sessions", label: "Artifacts: show the newer version", keys: [{ chord: { key: "]" }, scope: "outside-fields" }] },
	{
		id: "detailsBrowser",
		category: "sessions",
		label: "Open the details sidebar's Browser tab, in the desktop app",
		command: "Open Browser",
		keys: [{ chord: { key: "l", mod: true, shift: true }, scope: "anywhere" }],
	},
	{
		id: "maximizePane",
		category: "sessions",
		label: "Maximize the focused pane of a split, or put it back",
		command: "Maximize or restore pane",
		keys: [{ chord: { key: "f", ctrl: true, shift: true }, scope: "anywhere" }],
	},
	{ id: "settings", category: "general", label: "Open or close settings", command: "Toggle settings", keys: [{ chord: { key: ",", mod: true }, scope: "anywhere" }] },
	{
		id: "settingsSearch",
		category: "general",
		label: "Settings: search the sections, or omp settings' rows while that section shows",
		command: "Search settings",
		keys: [{ chord: { key: "/" }, scope: "outside-fields" }],
	},
	{ id: "saveEdit", category: "general", label: "Settings: save the row or section you are editing", keys: [{ chord: { key: "Enter", mod: true }, scope: "anywhere" }] },
	{ id: "back", category: "general", label: "Go back", command: "Go back", keys: [{ chord: { key: "[", mod: true }, scope: "anywhere" }] },
	{ id: "forward", category: "general", label: "Go forward", command: "Go forward", keys: [{ chord: { key: "]", mod: true }, scope: "anywhere" }] },
	{ id: "help", category: "general", label: "Open or close the keyboard shortcuts in Settings", command: "Show keyboard shortcuts", keys: [{ chord: { key: "?" }, scope: "outside-fields" }] },
	{ id: "restore", category: "sessions", label: "Leave a maximized pane, or close the pane a split added", keys: [{ chord: { key: "Escape" }, scope: "anywhere" }] },
	{ id: "browserRestore", category: "sessions", label: "Put a maximized Browser back in the sidebar", keys: [{ chord: { key: "Escape" }, scope: "anywhere" }] },
	{ id: "browserPickSelect", category: "sessions", label: "Browser, while picking: select an element", keys: [{ chord: { key: "v" }, scope: "outside-fields" }] },
	{ id: "browserPickRegion", category: "sessions", label: "Browser, while picking: draw a box around an area", keys: [{ chord: { key: "r" }, scope: "outside-fields" }] },
	{ id: "browserPickDraw", category: "sessions", label: "Browser, while picking: draw freehand", keys: [{ chord: { key: "d" }, scope: "outside-fields" }] },
	{ id: "browserPickErase", category: "sessions", label: "Browser, while picking: remove a box or a line", keys: [{ chord: { key: "e" }, scope: "outside-fields" }] },
	{ id: "canvasClose", category: "sessions", label: "Canvas: clear the selection, or close the Canvas", keys: [{ chord: { key: "Escape" }, scope: "anywhere" }] },
	{ id: "canvasSelect", category: "sessions", label: "Canvas: select elements in the frames", keys: [{ chord: { key: "v" }, scope: "outside-fields" }] },
	{ id: "canvasInteract", category: "sessions", label: "Canvas: use the app in the frames", keys: [{ chord: { key: "i" }, scope: "outside-fields" }] },
	{ id: "canvasHand", category: "sessions", label: "Canvas: drag anywhere to pan", keys: [{ chord: { key: "h" }, scope: "outside-fields" }] },
	{ id: "canvasUndo", category: "sessions", label: "Canvas: undo the last change", keys: [{ chord: { key: "z", mod: true }, scope: "anywhere" }] },
	{ id: "canvasRedo", category: "sessions", label: "Canvas: redo the change undone", keys: [{ chord: { key: "z", mod: true, shift: true }, scope: "anywhere" }] },
	{ id: "studioClose", category: "sessions", label: "Studio: leave the prompt box, or close the Studio", keys: [{ chord: { key: "Escape" }, scope: "anywhere" }] },
	{ id: "studioPrevious", category: "sessions", label: "Studio: show the take before", keys: [{ chord: { key: "ArrowLeft" }, scope: "outside-fields" }] },
	{ id: "studioNext", category: "sessions", label: "Studio: show the next take", keys: [{ chord: { key: "ArrowRight" }, scope: "outside-fields" }] },
	{ id: "studioKeep", category: "sessions", label: "Studio: keep the take shown", keys: [{ chord: { key: "Enter" }, scope: "outside-fields" }] },
	{ id: "studioDrop", category: "sessions", label: "Studio: drop the take shown", keys: [{ chord: { key: "Backspace" }, scope: "outside-fields" }] },
	{ id: "studioOriginal", category: "sessions", label: "Studio: hold to see the original under the take", keys: [{ chord: { key: "o" }, scope: "outside-fields" }] },
	{
		id: "focusComposer",
		category: "sessions",
		label: "Focus the composer",
		keys: [
			{ chord: { key: "/" }, scope: "outside-fields" },
			{ chord: { key: "i", mod: true }, scope: "anywhere" },
		],
	},
	{
		id: "answer",
		category: "sessions",
		label: "Answer the focused session's question with the option of that number, outside a text field or from the empty composer",
		// The composer's own digits: the conversation answers with them only while its draft is empty.
		keys: [...digitKeys({}, "outside-fields"), ...digitKeys({}, "composer")],
	},
	...SIDEBAR_TABS.map(({ value }): Shortcut => ({ id: value, category: "general", ...(isWebModuleId(value) ? moduleOf({ kind: value }).shortcuts.goTo : TAB_GO_TO[value]) })),
	{ id: "sessions", category: "general", label: "Go to the sessions", command: "Go to sessions", keys: [] },
	{ id: "notifications", category: "general", label: "Go to Notifications", command: "Go to notifications", keys: [{ goTo: "n" }] },
	{ id: "workspace", category: "general", label: "Choose the sidebar's workspace", keys: [{ goTo: "w" }] },
	// The arrows already move between the sidebar's names when one holds the focus; j and k open the next one from anywhere on the page.
	{ id: "routinesNext", category: "routines", label: "Routines: open the next routine", keys: [{ chord: { key: "j" }, scope: "outside-fields" }] },
	{ id: "routinesPrevious", category: "routines", label: "Routines: open the previous routine", keys: [{ chord: { key: "k" }, scope: "outside-fields" }] },
	{ id: "routinesRunNow", category: "routines", label: "Routines: run the open routine now", command: "Run routine now", keys: [{ chord: { key: "Enter", mod: true }, scope: "anywhere" }] },
	{ id: "routinesNew", category: "routines", label: "Routines: make a new routine", command: "New routine", keys: [] },
	{ id: "routinesClose", category: "routines", label: "Routines: close the open routine", keys: [{ chord: { key: "Escape" }, scope: "outside-fields" }] },
	{ id: "inboxNext", category: "inbox", label: "Inbox: open the next item", keys: [{ chord: { key: "j" }, scope: "outside-fields" }] },
	{ id: "inboxPrevious", category: "inbox", label: "Inbox: open the previous item", keys: [{ chord: { key: "k" }, scope: "outside-fields" }] },
	{ id: "inboxDone", category: "inbox", label: "Inbox: mark the open item done", command: "Mark inbox item done", keys: [{ chord: { key: "e" }, scope: "outside-fields" }] },
	{ id: "inboxSnooze", category: "inbox", label: "Inbox: snooze the open item for an hour", command: "Snooze inbox item", keys: [{ chord: { key: "s" }, scope: "outside-fields" }] },
	{
		id: "nextPullRequest",
		category: "pull-requests",
		label: "Pull requests: move to the next pull request, or show its details while one shows",
		keys: [
			{ chord: { key: "ArrowDown" }, scope: "outside-fields" },
			{ chord: { key: "j" }, scope: "outside-fields" },
		],
	},
	{
		id: "previousPullRequest",
		category: "pull-requests",
		label: "Pull requests: move to the previous pull request, or show its details while one shows",
		keys: [
			{ chord: { key: "ArrowUp" }, scope: "outside-fields" },
			{ chord: { key: "k" }, scope: "outside-fields" },
		],
	},
	{ id: "pullRequestOnGitHub", category: "pull-requests", label: "Pull requests: open the pull request on GitHub", keys: [{ chord: { key: "o" }, scope: "outside-fields" }] },
	{ id: "pullRequestActions", category: "pull-requests", label: "Pull requests: open the pull request's actions menu", keys: [{ chord: { key: "." }, scope: "outside-fields" }] },
	{ id: "giveToAgent", category: "pull-requests", label: "Pull requests: give the pull request's next move to an agent, through its quick action", keys: [{ chord: { key: "e" }, scope: "outside-fields" }] },
	{ id: "copyPullRequestNumber", category: "pull-requests", label: "Open pull request: copy #N", keys: [{ chord: { key: "k", mod: true, shift: true }, scope: "anywhere" }] },
	{ id: "copyPullRequestLink", category: "pull-requests", label: "Open pull request: copy its GitHub link", keys: [{ chord: { key: ",", mod: true, shift: true }, scope: "anywhere" }] },
	{ id: "pullRequestTab", category: "pull-requests", label: "Open pull request: show its Summary, Timeline, Code, CI, Comments, or Review draft tab", keys: digitKeys({ alt: true, shift: true }, "anywhere").slice(0, 6) },
	{ id: "commentOnPullRequest", category: "pull-requests", label: "Open pull request: open the comment and review composer", command: "Comment on pull request", keys: [{ chord: { key: "c" }, scope: "outside-fields" }] },
	{ id: "rebaseBehindPullRequests", category: "pull-requests", label: "Pull requests: rebase every pull request behind its base, once confirmed", command: "Rebase pull requests behind", keys: [] },
	{ id: "mergeReadyPullRequests", category: "pull-requests", label: "Pull requests: queue a merge for every pull request ready, once confirmed", command: "Merge ready pull requests", keys: [] },
	...MODULE_LIST.flatMap(({ id, shortcuts }) => shortcuts.rows.map((row): Shortcut => ({ ...row, category: id }))),
	{
		id: "nextChangedFile",
		category: "changes",
		label: "Changes: open the next changed file",
		keys: [
			{ chord: { key: "ArrowDown" }, scope: "outside-fields" },
			{ chord: { key: "j" }, scope: "outside-fields" },
		],
	},
	{
		id: "previousChangedFile",
		category: "changes",
		label: "Changes: open the previous changed file",
		keys: [
			{ chord: { key: "ArrowUp" }, scope: "outside-fields" },
			{ chord: { key: "k" }, scope: "outside-fields" },
		],
	},
	{
		id: "reviewChanges",
		category: "changes",
		label: "Review the focused session's changes from its first changed file, while the details sidebar shows its Overview",
		keys: [{ chord: { key: "g", mod: true, shift: true }, scope: "anywhere" }],
	},
	{ id: "moveUp", category: "general", label: "Move the focused repository, section, or pull request of the pull request list up", keys: [{ chord: { key: "ArrowUp", alt: true, shift: true }, scope: "anywhere" }] },
	{ id: "moveDown", category: "general", label: "Move the focused repository, section, or pull request of the pull request list down", keys: [{ chord: { key: "ArrowDown", alt: true, shift: true }, scope: "anywhere" }] },
];

/** The categories Settings › Keyboard lists the shortcuts under, in order: the core's, then each tab's in the sidebar's order but one with no shortcut of its own, then Changes. */
export const SHORTCUT_CATEGORIES: readonly { id: ShortcutCategory; label: string }[] = [
	{ id: "general", label: "General" },
	{ id: "sessions", label: "Sessions" },
	...SIDEBAR_TABS.flatMap(({ value, label }): { id: ShortcutCategory; label: string }[] => {
		if (!isWebModuleId(value)) return SHORTCUTS.some(({ category }) => category === value) ? [{ id: value, label }] : [];
		const { shortcuts } = moduleOf({ kind: value });
		return shortcuts.rows.length > 0 ? [{ id: value, label: shortcuts.category }] : [];
	}),
	{ id: "changes", label: "Changes" },
];

const GO = "g";
/** How long G waits for the key it goes to. */
const GO_TO_MS = 1500;

/** The parts of a DOM or React key press that a chord reads. */
export type KeyEvent = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "metaKey" | "shiftKey">;

function keyOf({ key, code, metaKey, ctrlKey, altKey }: KeyEvent): string {
	// AZERTY needs physical number-row keys for shortcuts, and macOS Option turns a digit into a symbol (Option+1 types
	// ¡); unmodified symbols must still match as typed.
	if ((metaKey || ctrlKey || altKey) && /^Digit[0-9]$/.test(code)) return code.slice(5);
	// ⌘⇧, types `<` on a US layout, so a held ⌘ or Ctrl reads the comma key by its place.
	if ((metaKey || ctrlKey) && code === "Comma") return ",";
	if (/^[a-z]$/i.test(key)) return key.toLowerCase();
	// A letter key, or the / key, that types no ASCII character, on a Cyrillic layout or with macOS Option (Option+B
	// types ∫, Option+/ types ÷), matches by its physical key. An ASCII symbol matches as typed: AZERTY types `,` and `?`
	// on the M key.
	if (key.length === 1 && key.charCodeAt(0) > 127) {
		if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
		if (code === "Slash") return "/";
	}
	return key;
}

const plain = (event: KeyEvent): boolean => !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;

export const IS_MAC =
	typeof navigator !== "undefined" &&
	/mac/i.test((navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || "");

/** Whether `event` holds ⌘ on macOS, where Ctrl-click opens the context menu, or Ctrl elsewhere. */
export const modHeld = (event: { metaKey: boolean; ctrlKey: boolean }): boolean => (IS_MAC ? event.metaKey : event.ctrlKey);

export interface Match {
	id: ShortcutId;
	scope: Scope;
	/** Which of the shortcut's keys was pressed: its place in the shortcut's `keys`. */
	key: number;
}

/** Whether `event` presses `chord`. `mac` reads ⌘ as `mod` instead of Ctrl. */
export function pressesChord(event: KeyEvent, chord: Chord, mac = IS_MAC): boolean {
	const key = keyOf(event);
	// Which symbols need Shift depends on the layout (`?` is Shift+/ in US, Shift+, in AZERTY), so symbols ignore it,
	// apart from the comma, which ⌘, and ⌘⇧, tell apart.
	const symbol = key.length === 1 && !/[a-z0-9,]/.test(key);
	return (
		chord.key === key &&
		(mac || !chord.mac) &&
		event.metaKey === (mac && !!chord.mod) &&
		event.ctrlKey === (!!chord.ctrl || (!mac && !!chord.mod)) &&
		event.altKey === !!chord.alt &&
		(symbol || event.shiftKey === !!chord.shift)
	);
}

/**
 * The shortcuts `event` presses, in {@link SHORTCUTS} order. `previous` is the plain key pressed just before outside a
 * text field, which a G pair needs. `mac` reads ⌘ as `mod` instead of Ctrl.
 */
export function shortcutsFor(event: KeyEvent, previous: string | null = null, mac = IS_MAC): Match[] {
	const presses = (binding: Binding): boolean =>
		"goTo" in binding ? previous === GO && keyOf(event) === binding.goTo && plain(event) : pressesChord(event, binding.chord, mac);
	return SHORTCUTS.flatMap(({ id, keys }) =>
		keys.flatMap((binding, key): Match[] => (presses(binding) ? [{ id, scope: scopeOf(binding), key }] : [])),
	);
}

export const scopeOf = (binding: Binding): Scope => ("goTo" in binding ? "outside-fields" : binding.scope);

const KEY_LABEL: Record<string, string> = {
	Escape: "Esc",
	ArrowUp: "↑",
	ArrowDown: "↓",
	ArrowLeft: "←",
	ArrowRight: "→",
	Enter: IS_MAC ? "↩" : "Enter",
	Backspace: IS_MAC ? "⌫" : "Backspace",
	Tab: IS_MAC ? "⇥" : "Tab",
	" ": "Space",
};

/** `⇧⌘K` on macOS, `Ctrl+Shift+K` elsewhere. */
export function chordLabel({ key, mod, ctrl, alt, shift }: Chord): string {
	const name = KEY_LABEL[key] ?? key.toUpperCase();
	if (IS_MAC) return `${ctrl ? "⌃" : ""}${alt ? "⌥" : ""}${shift ? "⇧" : ""}${mod ? "⌘" : ""}${name}`;
	return [(mod || ctrl) && "Ctrl", alt && "Alt", shift && "Shift", name].filter(Boolean).join("+");
}

/** {@link chordLabel}, or `G then R` for a pair. */
export function bindingLabel(binding: Binding): string {
	if ("goTo" in binding) return `${GO.toUpperCase()} then ${binding.goTo.toUpperCase()}`;
	return chordLabel(binding.chord);
}

const EITHER = new Intl.ListFormat("en", { type: "disjunction" });

const KEYS = {} as Record<ShortcutId, readonly Binding[]>;
const LABELS = {} as Record<ShortcutId, readonly string[]>;
for (const { id, keys } of SHORTCUTS) {
	KEYS[id] = keys;
	// A shortcut that takes the same key in two scopes, such as the answer digits, names it once.
	LABELS[id] = [...new Set(keys.filter(binding => IS_MAC || !("chord" in binding) || !binding.chord.mac).map(bindingLabel))];
}

/** Every key that runs `id`: `[{ goTo: "m" }]`. */
export const shortcutBindings = (id: ShortcutId): readonly Binding[] => KEYS[id];

/** Every key that runs `id`, one label each, as a tooltip's chips draw them: `["⌘/", "?"]`. */
export const shortcutLabels = (id: ShortcutId): readonly string[] => LABELS[id];

/** Every key that runs `id`, as prose names them: `⌘/ or ?`. */
export const shortcutKeys = (id: ShortcutId): string => EITHER.format(shortcutLabels(id));

/**
 * What one shortcut does, given which of its keys was pressed, its place in the shortcut's `keys`. Returning `false`
 * means the action does not apply now, so the key keeps its usual meaning.
 */
export type ShortcutHandler = (key: number) => boolean | void;

/** What to do for each shortcut. */
export type ShortcutHandlers = Partial<Record<ShortcutId, ShortcutHandler>>;

type HandledEvent = KeyEvent & Pick<KeyboardEvent, "defaultPrevented" | "preventDefault">;

/** Runs the first handler in scope that takes the key. A key something nearer already handled is left alone. */
function dispatch(event: HandledEvent, handlers: ShortcutHandlers, inScope: (scope: Scope) => boolean, previous: string | null): void {
	if (event.defaultPrevented) return;
	for (const { id, scope, key } of shortcutsFor(event, previous)) {
		const handler = handlers[id];
		if (handler && inScope(scope) && handler(key) !== false) {
			event.preventDefault();
			record("command", commandKey(id), "keyboard");
			return;
		}
	}
}

/**
 * Feed it every key the page sees; it returns the key a G pair can complete with: the plain key pressed just before
 * outside a text field, within {@link GO_TO_MS}. A key typed into a field, or any chord, breaks the pair.
 */
export function pairing(): (event: KeyEvent & Pick<KeyboardEvent, "timeStamp">, outsideFields: boolean) => string | null {
	let last: { key: string; at: number } | null = null;
	return (event, outsideFields) => {
		const previous = last && event.timeStamp - last.at < GO_TO_MS ? last.key : null;
		last = outsideFields && plain(event) ? { key: keyOf(event), at: event.timeStamp } : null;
		return previous;
	};
}

/**
 * Every `useShortcuts` of the page, tried for each key press by precedence: the highest rank first, and the first
 * handler that takes the key ends the press. A rank is assigned when its component first renders, so a component
 * renders after the ones that contain it and mounts after the ones already on the page: a page beats the App's
 * shared bindings, and a dialog beats the page under it. Within one rank, {@link SHORTCUTS} order decides.
 */
export interface ShortcutStack {
	/** Registers the handlers `read` returns at `rank`. Returns what removes them. */
	add(rank: number, read: () => ShortcutHandlers): () => void;
	/** Offers a key press to each registration in turn. `outside` is whether no text field has focus; `previous` is the key a G pair completes with. */
	dispatch(event: HandledEvent, outside: boolean, previous: string | null): void;
	/** Every shortcut some registration handles, each running as its keys do: the highest registration first, until one takes it. */
	handlers(): ShortcutHandlers;
	readonly size: number;
}

export function createShortcutStack(): ShortcutStack {
	const entries: { rank: number; read: () => ShortcutHandlers }[] = [];
	return {
		add(rank, read) {
			const entry = { rank, read };
			entries.push(entry);
			entries.sort((a, b) => b.rank - a.rank);
			return () => {
				entries.splice(entries.indexOf(entry), 1);
			};
		},
		dispatch(event, outside, previous) {
			const inScope = (scope: Scope): boolean => scope === "anywhere" || (scope === "outside-fields" && outside);
			for (const { read } of entries) {
				if (event.defaultPrevented) return;
				dispatch(event, read(), inScope, previous);
			}
		},
		handlers() {
			const ids = new Set(entries.flatMap(({ read }) => Object.entries(read()).flatMap(([id, handler]) => (handler === undefined ? [] : [id as ShortcutId]))));
			return Object.fromEntries(
				[...ids].map((id): [ShortcutId, ShortcutHandler] => [
					id,
					key =>
						entries.some(({ read }) => {
							const handler = read()[id];
							return handler !== undefined && handler(key) !== false;
						}),
				]),
			);
		},
		get size() {
			return entries.length;
		},
	};
}

const stack = createShortcutStack();
const nextKey = pairing();
let ranks = 0;

/** What the command palette runs: every shortcut the page's registrations handle now, as {@link ShortcutStack} `handlers` gives them. */
export const registeredHandlers = (): ShortcutHandlers => stack.handlers();

/** The page's one keydown listener, attached while any component registers shortcuts. */
function onKeyDown(event: KeyboardEvent): void {
	if (event.isComposing) return;
	const outside = !isTypingTarget(event.target);
	stack.dispatch(event, outside, nextKey(event, outside));
}

/**
 * Runs `handlers` for page-wide shortcuts, and returns the key handler a composer's text field attaches for `composer`
 * ones. That handler runs before the page-wide listener, so a composer binding wins over a page-wide one on the same key.
 * Page-wide handlers share one window listener and try in the order of {@link ShortcutStack}.
 */
export function useShortcuts(handlers: ShortcutHandlers): (event: ReactKeyboardEvent) => void {
	const latest = useRef(handlers);
	latest.current = handlers;
	const [rank] = useState(() => ++ranks);
	useEffect(() => {
		const remove = stack.add(rank, () => latest.current);
		window.addEventListener("keydown", onKeyDown);
		return () => {
			remove();
			if (stack.size === 0) window.removeEventListener("keydown", onKeyDown);
		};
	}, [rank]);
	return useCallback((event: ReactKeyboardEvent) => {
		if (!event.nativeEvent.isComposing) dispatch(event, latest.current, scope => scope === "composer", null);
	}, []);
}

/**
 * The key handler for `handlers` that a dialog's popup attaches, so its keys work only while the focus is inside it.
 * Nothing registers on the page, so every other key still goes through {@link useShortcuts}.
 */
export function usePopupShortcuts(handlers: ShortcutHandlers): (event: ReactKeyboardEvent) => void {
	const latest = useRef(handlers);
	latest.current = handlers;
	return useCallback((event: ReactKeyboardEvent) => {
		if (event.nativeEvent.isComposing) return;
		const outside = !isTypingTarget(event.target);
		dispatch(event, latest.current, scope => scope === "anywhere" || (scope === "outside-fields" && outside), null);
	}, []);
}

/**
 * Runs `dismiss` on every Escape the page sees, for something transient such as a hover card or an armed button to
 * dismiss itself; a key the help lists belongs in {@link SHORTCUTS} instead. Without `capture` it hears the key on the
 * document, before the page-wide shortcuts; with it, on the window before any other handler, so `dismiss` can keep the
 * key from all of them. Returns what stops listening.
 */
export function onPageEscape(dismiss: (event: KeyboardEvent) => void, { capture = false, signal }: { capture?: boolean; signal?: AbortSignal } = {}): () => void {
	const target: GlobalEventHandlers = capture ? window : document;
	const listener = (event: KeyboardEvent) => {
		if (event.key === "Escape") dismiss(event);
	};
	target.addEventListener("keydown", listener, { capture, signal });
	return () => target.removeEventListener("keydown", listener, { capture });
}
