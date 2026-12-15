// Points an agent at the decisions that cover a file it changes. The first time a session's `edit`, `write`, or `ast_edit`
// changes a file, the accepted records in that repository's `docs/decisions/` (or `decisions/`, `docs/adr/`, `doc/adr/`) whose
// `governs:` globs match it are named after the call's result, each record once per session. `decision-records/records.ts`
// holds the matching and the note.
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { changedFiles, DecisionNotes } from "./decision-records/records";

const TOOLS = ["edit", "write", "ast_edit"];

export default function decisionRecords(pi: ExtensionAPI) {
	const notes = new DecisionNotes();

	pi.on("tool_result", (event, ctx) => {
		if (event.isError || !TOOLS.includes(event.toolName)) return;
		const note = notes.note(changedFiles(event.toolName, event.input as Record<string, unknown>, ctx.cwd));
		if (note) return { additionalContext: note };
	});
}
