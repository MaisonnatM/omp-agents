/** The building blocks of an integration row: its brand tile, the list surface, the row itself, and its callouts. */
import type { IconComponent } from "@/lib/icon-context";
import { type ReactNode, useRef } from "react";
import { cn } from "@/lib/utils";
import { SiteIcon } from "../site-icon";
import { type BrandLogo, BrandMark } from "./brand-logos";

interface MarkTileProps {
	logo?: BrandLogo | null;
	icon?: IconComponent;
	/** The host whose site icon, fetched by the server, stands in for a missing `logo`, such as a remote MCP server's. */
	site?: string | null;
	name: string;
}

/** A row's mark on its tile: a brand's mark in its colors, else `icon`, else `site`'s icon, else `name`'s first letter. */
export function MarkTile({ logo = null, icon: Icon, site = null, name }: MarkTileProps) {
	return (
		<span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-surface-5 text-foreground shadow-surface-2">
			{logo ? (
				<BrandMark logo={logo} className="size-5" />
			) : Icon ? (
				<Icon className="size-4 text-muted-foreground" />
			) : (
				<SiteIcon hostname={site} className="size-5" fallback={<span className="text-sm font-medium text-muted-foreground">{name.charAt(0).toUpperCase()}</span>} />
			)}
		</span>
	);
}

/** The raised surface of a list of rows, a hairline between rows, for a list that is not of {@link IntegrationRow}s. */
export const LIST_SURFACE = "divide-y divide-border overflow-hidden rounded-xl bg-surface-3 shadow-surface-2";

/** Integration rows on one raised surface, a hairline between rows. */
export function IntegrationList({ label, children }: { label: string; children: ReactNode }) {
	return (
		<ul aria-label={label} className={LIST_SURFACE}>
			{children}
		</ul>
	);
}

interface IntegrationRowProps {
	name: string;
	/** The row's {@link MarkTile}. */
	mark: ReactNode;
	status: ReactNode;
	/** What connecting it gives you. */
	summary: ReactNode;
	/** Where the connection lives, as short facts under the summary. */
	meta: ReactNode;
	actions: ReactNode;
	/** Callouts, tools, and forms under the row, aligned with its text. */
	children?: ReactNode;
}

/** One integration: its brand mark, name, status, and buttons, then whatever it has to say under them. */
export function IntegrationRow({ name, mark, status, summary, meta, actions, children }: IntegrationRowProps) {
	return (
		<li className="p-4">
			<div className="flex items-start gap-3.5">
				{mark}
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
						<h3 className="text-sm font-medium">{name}</h3>
						{status}
					</div>
					<p className="mt-0.5 text-sm text-pretty text-muted-foreground">{summary}</p>
					<div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">{meta}</div>
				</div>
				<div className="flex shrink-0 items-center gap-1.5">{actions}</div>
			</div>
			{children && <div className="mt-3 space-y-3 sm:pl-[54px]">{children}</div>}
		</li>
	);
}

/** A dot between two of a row's meta facts. */
export const MetaDot = () => <span aria-hidden>·</span>;

/**
 * Whether each row counts as connected: as it was when the list first showed it, until `epoch` changes, so a sign-in
 * or sign-out does not move the row to the other group under the pointer. A Refresh or a reopened page regroups.
 */
export function useHeldConnected<T>(items: readonly T[], keyOf: (item: T) => string, connected: (item: T) => boolean, epoch: unknown): (item: T) => boolean {
	const held = useRef<{ epoch: unknown; byKey: Map<string, boolean> } | null>(null);
	if (!held.current || !Object.is(held.current.epoch, epoch)) held.current = { epoch, byKey: new Map() };
	const { byKey } = held.current;
	for (const item of items) if (!byKey.has(keyOf(item))) byKey.set(keyOf(item), connected(item));
	return item => byKey.get(keyOf(item)) ?? connected(item);
}

const TONE = {
	info: "bg-info-surface text-foreground ring-info/20 [&_svg]:text-info-foreground",
	warning: "bg-warning-surface text-foreground ring-warning/20 [&_svg]:text-warning-foreground",
	danger: "bg-destructive-light text-foreground ring-destructive/20 [&_svg]:text-destructive-foreground",
};

interface CalloutProps {
	tone: keyof typeof TONE;
	icon: IconComponent;
	/** `status` for progress, `alert` for the outcome of what you just did, `group` with a `label` for a question; none for a standing state. */
	role?: "status" | "alert" | "group";
	label?: string;
	/** A button that resolves what the callout says, at its end. */
	action?: ReactNode;
	children: ReactNode;
}

/** A tinted note inside a row: a sign-in waiting on you, a question, or why the connection fails. */
export function Callout({ tone, icon: Icon, role, label, action, children }: CalloutProps) {
	return (
		<div role={role} aria-label={label} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-3 py-2.5 text-sm ring-1 ring-inset", TONE[tone])}>
			<div className="flex min-w-0 flex-1 basis-64 items-start gap-2.5">
				<Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
				<div className="min-w-0 text-pretty">{children}</div>
			</div>
			{action && <div className="ms-auto shrink-0 [&_svg]:text-current">{action}</div>}
		</div>
	);
}
