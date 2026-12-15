import { type Ref, useContext, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/tooltip";
import { errorText } from "../../src/json";
import type { SessionLists } from "../use-session-lists";
import { SessionListsContext, useDashboardActions } from "./dashboard-context";
import { toasts } from "./toaster";

interface SessionTitleProps {
	sessionId: string;
	/** The title the header shows, which the field starts from. */
	title: string;
}

/** Where the title stands: shown, with the focus back on it after Enter or Escape closed the field, or typed into. */
type Phase = { kind: "shown"; refocus: boolean } | { kind: "editing" };

/**
 * A rename of session `sessionId` sent and not yet heard back as its title: `to` shows while the title is still `from`.
 * `taken` once the server took it, and `seen` the roster on screen then, `null` before.
 */
interface Rename {
	sessionId: string;
	from: string;
	to: string;
	taken: boolean;
	seen: SessionLists | null;
}

/**
 * Renames of session `sessionId`, whose title is `title`: `shown` is the title to show, the new one at once, until the
 * server's word comes back; a refused rename puts the old one back and says why. `pending` while one waits.
 */
export function usePendingRename(sessionId: string, title: string): { shown: string; pending: boolean; rename: (to: string) => void } {
	const { request } = useDashboardActions();
	const roster = useContext(SessionListsContext);
	const [renamed, setRenamed] = useState<Rename | null>(null);
	// The title is the server's word once it changes, or once a roster push after the server took the rename still shows the old one, as when the server kept it.
	if (renamed !== null) {
		if (renamed.sessionId !== sessionId || renamed.from !== title || (renamed.seen !== null && renamed.seen !== roster)) setRenamed(null);
		else if (renamed.taken && renamed.seen === null && roster !== null) setRenamed({ ...renamed, seen: roster });
	}
	const pending = renamed?.sessionId === sessionId && renamed.from === title;
	const shown = pending ? renamed.to : title;
	const rename = (to: string): void => {
		const mine: Rename = { sessionId, from: title, to, taken: false, seen: null };
		setRenamed(mine);
		request({ t: "rename-session", sessionId, title: to }).then(
			() => setRenamed(current => (current === mine ? { ...mine, taken: true } : current)),
			(err: unknown) => {
				setRenamed(current => (current === mine ? null : current));
				toasts({ title: "Could not rename the session", description: errorText(err) });
			},
		);
	};
	return { shown, pending, rename };
}

/**
 * A session's title in its pane header, which a click turns into a field that renames the session: Enter or leaving the
 * field saves, Escape cancels. A title left empty or unchanged saves nothing.
 */
export function SessionTitle({ sessionId, title }: SessionTitleProps) {
	const { shown, rename } = usePendingRename(sessionId, title);
	const [phase, setPhase] = useState<Phase>({ kind: "shown", refocus: false });
	const button = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (phase.kind === "shown" && phase.refocus) button.current?.focus();
	}, [phase]);
	if (phase.kind === "editing") return <TitleField title={shown} onRename={rename} onClose={refocus => setPhase({ kind: "shown", refocus })} />;
	return (
		<Tooltip content="Rename" side="bottom">
			<button
				ref={button}
				type="button"
				className="block max-w-full cursor-text truncate rounded-sm text-left outline-none hover:underline hover:decoration-muted-foreground hover:underline-offset-4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
				onClick={() => setPhase({ kind: "editing" })}
			>
				{shown}
			</button>
		</Tooltip>
	);
}

interface TitleFieldProps {
	title: string;
	onRename: (title: string) => void;
	onClose: (refocus: boolean) => void;
	inputRef?: Ref<HTMLInputElement>;
	/** Sizes the field, the header's by default. */
	className?: string;
}

/** The field one rename is typed into, mounted for that rename alone, so what it settled never carries into the next. */
export function TitleField({ title, onRename, onClose, inputRef, className = "h-7 w-80 text-sm font-medium" }: TitleFieldProps) {
	const [draft, setDraft] = useState(title);
	// Set as the field closes, before React removes it, so the blur its removal may fire saves nothing.
	const closing = useRef(false);
	const close = (refocus: boolean): void => {
		closing.current = true;
		onClose(refocus);
	};
	const save = (refocus: boolean): void => {
		const next = draft.trim();
		close(refocus);
		if (next && next !== title) onRename(next);
	};
	return (
		<form
			className="flex min-w-0"
			onSubmit={event => {
				event.preventDefault();
				save(true);
			}}
		>
			<input
				ref={inputRef}
				autoFocus
				aria-label="Session title"
				value={draft}
				onFocus={event => event.currentTarget.select()}
				onChange={event => setDraft(event.target.value)}
				onBlur={() => {
					if (!closing.current) save(false);
				}}
				onKeyDown={event => {
					if (event.key !== "Escape") return;
					event.preventDefault();
					event.stopPropagation();
					close(true);
				}}
				className={cn("min-w-0 max-w-full rounded-md border border-input bg-background px-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", className)}
			/>
		</form>
	);
}
