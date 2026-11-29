import { useContext, useEffect, useRef, useState } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { errorText } from "../../src/json";
import type { SessionLists } from "../use-session-lists";
import { SessionsTabContext, useDashboardActions } from "./dashboard-context";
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
 * A session's title in its pane header, which a click turns into a field that renames the session: Enter or leaving the
 * field saves, Escape cancels. A title left empty or unchanged saves nothing. The new title shows at once; a refused
 * rename puts the old one back and says why.
 */
export function SessionTitle({ sessionId, title }: SessionTitleProps) {
	const { request } = useDashboardActions();
	const roster = useContext(SessionsTabContext)?.sessions ?? null;
	const [phase, setPhase] = useState<Phase>({ kind: "shown", refocus: false });
	const [renamed, setRenamed] = useState<Rename | null>(null);
	const button = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (phase.kind === "shown" && phase.refocus) button.current?.focus();
	}, [phase]);
	// The title is the server's word once it changes, or once a roster push after the server took the rename still shows the old one, as when the server kept it.
	if (renamed !== null) {
		if (renamed.sessionId !== sessionId || renamed.from !== title || (renamed.seen !== null && renamed.seen !== roster)) setRenamed(null);
		else if (renamed.taken && renamed.seen === null && roster !== null) setRenamed({ ...renamed, seen: roster });
	}
	const shown = renamed?.sessionId === sessionId && renamed.from === title ? renamed.to : title;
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

/** The field one rename is typed into, mounted for that rename alone, so what it settled never carries into the next. */
function TitleField({ title, onRename, onClose }: { title: string; onRename: (title: string) => void; onClose: (refocus: boolean) => void }) {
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
				className="h-7 w-80 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
			/>
		</form>
	);
}
