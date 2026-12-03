/** `IntentSummary`, the few lines over a session's changed files that say what the change is for, in the agent's own words. */
import type { View } from "../../../src/shared/sessions";
import type { Item } from "../../../src/shared/transcript";
import { Tooltip } from "@/components/ui/tooltip";
import { itemsSelector, usePaneSelect } from "../../pane-store";

/** Markdown marks at a line's start, such as a heading, a quote, or a list bullet. */
const LEAD_MARKS = /^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/;

/** The first paragraph of `text` as plain words: its line breaks joined and its emphasis, code, and link marks dropped. */
function firstParagraph(text: string): string {
	const paragraph = text.trim().split(/\n\s*\n/)[0] ?? "";
	return paragraph
		.split("\n")
		.map(line => line.replace(LEAD_MARKS, ""))
		.join(" ")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/[*_`]+/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** The first paragraph of the latest finished reply, or `null` before the agent finished one. */
const LAST_REPLY = itemsSelector((items: Item[]): string | null => {
	for (let at = items.length - 1; at >= 0; at--) {
		const item = items[at]!;
		if (item.kind !== "assistant" || item.streaming) continue;
		const words = firstParagraph(item.text);
		if (words !== "") return words;
	}
	return null;
});

/**
 * The opening of the agent's latest finished reply, over the files it changed, so the list reads as what the change is
 * for before it reads as paths. It says whose words they are, and shows nothing before the agent finished a reply.
 */
export function IntentSummary({ view, className }: { view: View; className?: string }) {
	const reply = usePaneSelect(view, LAST_REPLY);
	if (reply === null) return null;
	return (
		<Tooltip content={reply} side="bottom">
			<p className={className}>
				<span className="font-medium text-foreground">Agent’s last reply</span>
				<span className="line-clamp-3 text-muted-foreground">{reply}</span>
			</p>
		</Tooltip>
	);
}
