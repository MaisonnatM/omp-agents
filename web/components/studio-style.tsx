/**
 * `StudioStyleTab`: the **Studio**'s Style tab, its **Style guide** `style.md` as text the user edits and saves. The
 * Studio adds lines to it at each capture and kept take, and every take prompt includes it.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { activityControl } from "../activity";
import { useAction } from "../use-action";
import type { StudioStyle } from "../use-studio-style";

export function StudioStyleTab({ style }: { style: StudioStyle }) {
	// The user's unsaved text, `null` while it matches the guide, so a capture's new lines show at once.
	const [draft, setDraft] = useState<string | null>(null);
	const saved = style.markdown ?? "";
	const dirty = draft !== null && draft !== saved;
	const save = useAction(async () => {
		if (draft === null) return;
		await style.save(draft);
		setDraft(null);
	}, "Could not save the style guide");

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<form
				className="flex min-h-0 flex-1 flex-col"
				onSubmit={event => {
					event.preventDefault();
					if (dirty) save.run();
				}}
			>
				<textarea
					{...activityControl("studio.style")}
					aria-label="style.md"
					value={draft ?? saved}
					disabled={style.markdown === undefined}
					spellCheck={false}
					placeholder="Capture a page: its colors, corner radius, type, and icons show here, and so do the choices of each take you keep."
					onChange={event => setDraft(event.target.value)}
					onKeyDown={event => {
						if (event.key === "s" && (event.metaKey || event.ctrlKey)) {
							event.preventDefault();
							if (dirty) save.run();
						}
					}}
					className="min-h-0 flex-1 resize-none bg-background px-3 py-2.5 font-mono text-xs leading-5 outline-none placeholder:font-sans placeholder:text-sm placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-inset"
				/>
				<div className="flex shrink-0 items-center gap-2 border-t border-border p-3">
					<p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">Sent with every take.</p>
					<Button type="button" variant="ghost" size="compact" disabled={!dirty} onClick={() => setDraft(null)}>
						Discard
					</Button>
					<Button {...activityControl("studio.style.save")} type="submit" size="compact" disabled={!dirty} loading={save.pending}>
						Save
					</Button>
				</div>
			</form>
		</div>
	);
}
