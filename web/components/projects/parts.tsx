/** The pieces a project's sub-tabs share: the panel, its empty note, the add field at its foot, a line's hover actions, a status badge, and a session's link. */
import { IconTrashCan } from "central-icons";
import { type ComponentType, type ReactNode, useState } from "react";
import { collapseSpaces } from "../../../src/shared/collapse-spaces";
import type { ProjectChange } from "../../../src/shared/projects";
import { hashForSession, type RosterHost } from "../../../src/shared/sessions";
import type { KnownSessions } from "../../labels";
import { hashForView } from "../../routing";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";

/** The toast id of a project's **Undo**, so a later removal replaces the last one's offer. */
export const PROJECT_UNDO = "project-undo";

/** Sends a change to the open project; the page shows it before the server answers. */
export type OnProjectChange = (change: ProjectChange) => void;

/** A sub-tab's content, named by its tab, with an optional toolbar line above it. */
export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
	return (
		<section aria-label={title} className="flex min-w-0 flex-col">
			{action && <div className="flex h-11 items-center px-2">{action}</div>}
			{children}
		</section>
	);
}

/** What a card says while it holds nothing. */
export function EmptyNote({ children }: { children: ReactNode }) {
	return <p className="px-4 py-3 text-sm text-pretty text-muted-foreground">{children}</p>;
}

/** The dot's color of a status that asks for a look: blue while it runs, orange while it stalls; `null`, gray, for one that needs none. */
export type StatusTone = "info" | "warning" | null;

const TONE_COLOR: Record<NonNullable<StatusTone>, string> = { info: "var(--info)", warning: "var(--warning)" };

/** Running or ended, for a session; running, stalled, done, archived, or not started, for a project. */
export function StatusBadge({ tone, children }: { tone: StatusTone; children: ReactNode }) {
	return (
		<Badge variant="dot" size="compact" color={tone === null ? "gray" : TONE_COLOR[tone]}>
			{children}
		</Badge>
	);
}

/** A line's icon button that shows while the line is hovered or focused, and always on touch or while its work runs. */
export function RowAction({ control, tooltip, label, icon: Icon, pending, onClick }: { control: Parameters<typeof activityControl>[0]; tooltip: string; label: string; icon: ComponentType; pending?: boolean; onClick: () => void }) {
	return (
		<Tooltip content={tooltip}>
			<Button
				{...activityControl(control)}
				variant="ghost"
				size="icon-xs"
				aria-label={label}
				loading={pending}
				className={cn("size-6 shrink-0 text-muted-foreground opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100", pending && "opacity-100")}
				onClick={onClick}
			>
				<Icon />
			</Button>
		</Tooltip>
	);
}

export function RemoveButton({ control, label, onClick }: { control: "projects.step.remove" | "projects.decision.remove"; label: string; onClick: () => void }) {
	return <RowAction control={control} tooltip="Remove" label={label} icon={IconTrashCan} onClick={onClick} />;
}

/** A card's foot: a field that adds a line on Enter and empties for the next one; its text lines up with the card's title. */
export function AddLine({ control, label, onAdd }: { control: "projects.step.add" | "projects.decision.add" | "projects.log.add"; label: string; onAdd: (text: string) => void }) {
	const [text, setText] = useState("");
	return (
		<div className="flex flex-col border-t border-border px-3 py-1.5">
			<input
				{...activityControl(control)}
				aria-label={label}
				placeholder={`${label}…`}
				value={text}
				onChange={event => setText(event.target.value)}
				onKeyDown={event => {
					if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
					const line = collapseSpaces(text);
					if (!line) return;
					onAdd(line);
					setText("");
				}}
				className="h-7 rounded-md bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground hover:bg-accent/50 focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-ring"
			/>
		</div>
	);
}

/** The sessions a project's names come from; `machineName` is set for a paired machine's project, whose ended sessions this computer holds no copy of. */
export interface ProjectSessions extends KnownSessions {
	machineName?: string;
}

/** Where session `id` opens; a paired machine's running one opens by its `host`, since only this computer's sessions open by id. */
export const sessionHref = (id: string, host: RosterHost | null): string => (host?.machine ? hashForView({ kind: "live", instanceId: host.instanceId, agentId: null }) : hashForSession(id));

/** A session a project names, with its name and its live host while it runs. */
export interface SessionRef {
	id: string;
	name: string;
	host: RosterHost | null;
}

/** A link to a session, with a dot that says whether it runs; `label` stands in for its name, which the tooltip still gives, and `idle` for "ended" while it does not run. */
export function SessionLink({ session, label, idle = "ended" }: { session: SessionRef; label?: string; idle?: string }) {
	return (
		<Tooltip content={`${session.name}, ${session.host ? "running" : idle}`}>
			<a
				href={sessionHref(session.id, session.host)}
				className="inline-flex h-5 max-w-40 min-w-0 shrink-0 items-center gap-1.5 rounded-md px-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
			>
				<span className={cn("size-1.5 shrink-0 rounded-full", session.host ? "bg-success" : "bg-muted-foreground/50")} aria-hidden />
				<span className="truncate">{label ?? session.name}</span>
				<span className="sr-only">{session.host ? ", running" : `, ${idle}`}</span>
			</a>
		</Tooltip>
	);
}
