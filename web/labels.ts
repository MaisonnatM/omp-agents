/** Names the page gives things: sessions, models, providers, and the click gestures that open rows. */
import type { MouseEvent } from "react";
import type { PullRequestLink } from "../src/shared/github";
import { PROVIDER_NAMES } from "../src/shared/models";
import type { EndCause, PastSession, RosterHost, SessionSource } from "../src/shared/sessions";
import type { Workspace } from "../src/shared/workspaces";
import { IS_MAC, modHeld } from "./shortcuts";
import type { OpenMode } from "./routing";
import { segmentsOf } from "../src/shared/any-path";

/** A count of sessions that need you, as a badge's accessible name and tooltip say it: "1 session waiting on you". */
export const sessionsWaiting = (count: number): string => `${count} ${count === 1 ? "session" : "sessions"} waiting on you`;

/** `count` with the word for one or for many: "1 running session", "3 running sessions". */
export const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** What a workspace picker calls choosing no workspace. */
export const ALL_WORKSPACES = "All workspaces";

/** Words that keep their own casing in a label. */
const BRAND_WORDS: Record<string, string> = {
	deepseek: "DeepSeek",
	glm: "GLM",
	gpt: "GPT",
	minimax: "MiniMax",
	moonshotai: "Moonshot AI",
	openai: "OpenAI",
	openrouter: "OpenRouter",
	opencode: "OpenCode",
	oss: "OSS",
	xai: "xAI",
};

function labelWord(word: string): string {
	const brand = BRAND_WORDS[word.toLowerCase()];
	if (brand) return brand;
	// Sizes such as a `1m` context, `31b` parameters, or `a3b` active ones.
	if (/^a?\d+(\.\d+)?[bkm]$/i.test(word)) return word.toUpperCase();
	// Versions such as `4o`, and OpenAI's lowercase `o3`.
	if (/^(\d|o\d)/.test(word)) return word;
	return word[0].toUpperCase() + word.slice(1);
}

const labelWords = (words: string[]): string => words.filter(Boolean).map(labelWord).join(" ");

/** A provider id as its name: `openai-codex` reads `OpenAI Codex`. */
export const providerLabel = (provider: string): string => PROVIDER_NAMES[provider] ?? labelWords(provider.split("-"));

/** A skill name as its title: `poteto-mode` reads `Poteto Mode`. */
export const skillLabel = (name: string): string => labelWords(name.split(/[-_\s]+/));

/**
 * A model selector as people name the model, leaving its provider and org to the logo: `anthropic/claude-opus-5-5`
 * reads `Opus 5.5`. A `:suffix`, such as a thinking level or a router's `batch` tier, follows in parentheses.
 */
export function modelLabel(selector: string): string {
	const id = selector.slice(selector.lastIndexOf("/") + 1);
	const colon = id.indexOf(":");
	const name = (colon < 0 ? id : id.slice(0, colon))
		// Anthropic's older ids put the version first: `claude-3-5-sonnet` is Sonnet 3.5.
		.replace(/^claude-(?:([\d.-]*\d)-([a-z]+))?/, (_, version?: string, family?: string) => (version ? `${family}-${version}` : ""))
		.replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, "");
	const words: string[] = [];
	for (const word of name.split("-")) {
		const last = words.at(-1);
		// `5-5` is version 5.5 and `4-0` plain 4; longer numbers such as `gpt-4-1106` are builds, not minor versions.
		if (last !== undefined && /^\d{1,2}$/.test(last) && /^\d{1,2}$/.test(word)) {
			if (word !== "0") words[words.length - 1] = `${last}.${word}`;
		} else words.push(word);
	}
	const label = labelWords(words).replace(/^GPT (?=\d)/, "GPT-");
	return colon < 0 ? label : `${label} (${id.slice(colon + 1)})`;
}

/** Providers whose id is not the org that makes their models. */
const PROVIDER_ORGS: Record<string, string> = {
	"anthropic-api": "anthropic",
	"openai-codex": "openai",
	"opencode-go": "opencode",
	"opencode-zen": "opencode",
};

export const providerOrg = (provider: string): string => PROVIDER_ORGS[provider] ?? provider;

/** Model families that resellers such as Cursor serve under their own provider id. */
const FAMILY_ORGS: [RegExp, string][] = [
	[/^claude/, "anthropic"],
	[/^(gpt|o\d|codex)/, "openai"],
	[/^deepseek/, "deepseek"],
	[/^kimi/, "moonshotai"],
];

/** The org that makes a `provider/id` model: a router's `org/model` id names it, else the model family, else the provider. */
export function modelOrg(selector: string): string {
	const slash = selector.indexOf("/");
	const provider = selector.slice(0, slash);
	const id = selector.slice(slash + 1);
	const routed = id.indexOf("/");
	if (routed >= 0) return id.slice(0, routed).replace(/^~/, "");
	return FAMILY_ORGS.find(([family]) => family.test(id))?.[1] ?? providerOrg(provider);
}

/** ⌘-click on macOS and Ctrl-click elsewhere ({@link modHeld}) opens a row in a new pane. */
export const modeOf = (event: MouseEvent): OpenMode => (modHeld(event) ? "split" : "replace");

/** A subagent link opens in its conversation's pane, and beside it with the modifier held. */
export const subagentModeOf = (event: MouseEvent): OpenMode => (modHeld(event) ? "beside" : "replace");

/** The gesture {@link modeOf} reads as a split, as hints name it. */
export const SPLIT_CLICK = IS_MAC ? "⌘-click" : "Ctrl-click";

/**
 * How long ago `at` was: `19m`, `17h 5m`, `2d`. `compact` keeps only the largest whole unit and reads under a minute as
 * `<1m`, so the pull request rows' ages line up in a narrow column. A time ahead of `now` reads as no time ago.
 */
export function age(at: number, { compact = false, now = Date.now() }: { compact?: boolean; now?: number } = {}): string {
	const minutes = Math.max(0, Math.floor((now - at) / 60_000));
	if (compact && minutes < 1) return "<1m";
	if (minutes < 60) return `${minutes}m`;
	if (minutes < 60 * 24) return compact ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
	return `${Math.floor(minutes / (60 * 24))}d`;
}

/** The units a span of time reads in, largest first. */
const SPAN_UNITS = [
	{ unit: "d", seconds: 86_400 },
	{ unit: "h", seconds: 3600 },
	{ unit: "min", seconds: 60 },
	{ unit: "s", seconds: 1 },
] as const;

/** `seconds`, at least 1, in its largest unit and the next one's remainder when that is not 0: `3 d 9 h`, `1 h`, `14 min 30 s`. */
function spanWords(seconds: number): string {
	const index = SPAN_UNITS.findIndex(unit => seconds >= unit.seconds);
	const { unit, seconds: size } = SPAN_UNITS[index]!;
	const whole = `${Math.floor(seconds / size)} ${unit}`;
	const next = SPAN_UNITS[index + 1];
	const rest = next ? Math.floor((seconds % size) / next.seconds) : 0;
	return next && rest > 0 ? `${whole} ${rest} ${next.unit}` : whole;
}

/** How long until `at`, counted up to the whole second: `in 3 d 9 h`, `in 2 h 14 min`, `in 14 min 30 s`, `in 30 s`. */
export const countdownWords = (at: number, now: number): string => `in ${spanWords(Math.max(1, Math.ceil((at - now) / 1000)))}`;

/** How long something took, such as a run or a check: `3 s`, `1 min 5 s`, `under 1 s`. */
export const durationWords = (ms: number): string => (ms < 1000 ? "under 1 s" : spanWords(Math.round(ms / 1000)));

/** How a session relates to a pull request it names. */
export const LINK_VERB: Record<PullRequestLink, string> = { submitted: "submitted", worked: "worked on" };

/** When a page last read its data: the time alone today, else the date and time. */
export const readTime = (at: number): string =>
	new Date(at).toDateString() === new Date().toDateString() ? new Date(at).toLocaleTimeString() : new Date(at).toLocaleString();

/** A day as the lists show it: `Oct 5`. */
export const DAY_FORMAT = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const MONTH_FORMAT = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" });
const FULL_DAY_FORMAT = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const CLOCK_FORMAT = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** A `2026-10-05` date as `Oct 5`, read as a local date so it does not shift a day west of UTC. */
export const dateLabel = (date: string): string => DAY_FORMAT.format(new Date(`${date}T00:00`));

/** A time as a list dates it: `Oct 6` in `now`'s year, `Mar 2025` in an earlier one. */
export function dayLabel(at: string, now = new Date()): string {
	const date = new Date(at);
	return (date.getFullYear() === now.getFullYear() ? DAY_FORMAT : MONTH_FORMAT).format(date);
}

/** When something happened, as a list dates it: `2:05 PM` on `now`'s day, `Oct 9` earlier in its year, `Oct 9, 2025` before. */
export function listTime(at: number, now = new Date()): string {
	const date = new Date(at);
	if (date.toDateString() === now.toDateString()) return CLOCK_FORMAT.format(date);
	return (date.getFullYear() === now.getFullYear() ? DAY_FORMAT : FULL_DAY_FORMAT).format(date);
}

/** A size in bytes, in the largest unit under 1024: `1536` reads `1.5 KB`. */
export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	const units = ["KB", "MB", "GB", "TB"];
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit++;
	}
	return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

/** A command line with each absolute path cut to its last segment: `/usr/local/bin/node /a/b/tsc -w` reads `node tsc -w`. */
export const commandLabel = (command: string): string => command.replace(/(^|\s)\/(?:[^\s/]+\/)+(?=[^\s/])/g, "$1");

/** A directory's last segment: `~/code/webapp` reads `webapp`. */
export const folderName = (dir: string): string | undefined => segmentsOf(dir).pop();

/** Directory `dir`, as typed or displayed, is `workspace`; never when there is none. */
export const sameDir = (dir: string, workspace: Workspace | null): boolean => workspace !== null && (dir === workspace.cwd || dir === workspace.cwdDisplay);

/** The tooltip of a private session's mark, which every place showing one repeats. */
export const PRIVATE_NOTE = "Private: deleted with everything it wrote when it ends.";

/** What a private session's **End** reads once armed, since its second click deletes the session. */
export const CONFIRM_PRIVATE_END = "Confirm end and delete?";

/** A session's name without what hides the words that tell sessions apart: the `/skill:<name>` its first message opened with, and the files it attached, whose text follows their tag. */
const plainName = (name: string): string => name.replace(/^\/skill:\S+\s+(?=\S)/, "").replace(/\s*<file\b[\s\S]*?(?:<\/file>|$)/g, "").trim() || name;

export const hostLabel = (host: Pick<RosterHost, "sessionName" | "cwdDisplay">): string =>
	host.sessionName ? plainName(host.sessionName) : (folderName(host.cwdDisplay) ?? host.cwdDisplay);

export const pastLabel = (session: PastSession): string => (session.title ? plainName(session.title) : (folderName(session.cwdDisplay) ?? "Untitled session"));

/** The live and past sessions, which name a session and tell whether it still runs. */
export interface KnownSessions {
	hosts: RosterHost[];
	past: PastSession[];
}

/** What session `sessionId` reads as, and its live host while it runs. */
export function sessionLabel(sessionId: string, { hosts, past }: KnownSessions): { name: string; host: RosterHost | null } {
	const host = hosts.find(h => h.sessionId === sessionId) ?? null;
	const saved = host ? undefined : past.find(session => session.sessionId === sessionId);
	return { name: host ? hostLabel(host) : saved ? pastLabel(saved) : "Session", host };
}

export const SOURCE_LABELS: Record<SessionSource, string> = { omp: "omp", "claude-code": "Claude Code", codex: "Codex" };

/** Why a past session ended, as its page's header says it. */
export const END_LABELS: Record<EndCause, string> = {
	user: "ended by you",
	self: "ended itself",
	merge: "ended after merge",
	pilot: "ended by its project's Pilot",
	idle: "ended when idle",
	memory: "ended on low memory",
	discard: "discarded while idle",
};

/** A past session's header status: read-only, from which tool, and why the dashboard ended it. */
export function pastStatus(session: PastSession | null): string {
	const parts = ["Read-only"];
	if (session && session.source !== "omp") parts.push(SOURCE_LABELS[session.source]);
	if (session?.ended) parts.push(END_LABELS[session.ended]);
	return parts.join(" · ");
}
