import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActivityItem } from "../transcript-view";
import { ActivityGroup, ActivityVisibility, ToolsExpanded } from "./activity-group";
import { rowCacheFor } from "./transcript";

const tool = (id: string, status: "running" | "ok" | "error"): ActivityItem => ({ id, kind: "tool", name: "bash", summary: `summary ${id}`, status });
const thought: ActivityItem = { id: "t", kind: "thinking", text: "weighing options", streaming: false };

const render = (entries: ActivityItem[], { expanded = false, hideThinking = false, from = null as number | null, to = null as number | null } = {}) =>
	renderToStaticMarkup(
		<ToolsExpanded.Provider value={expanded}>
			<ActivityVisibility.Provider value={{ hideTools: false, hideThinking, toggleTools: () => {}, toggleThinking: () => {} }}>
				<ActivityGroup entries={entries} from={from} to={to} />
			</ActivityVisibility.Provider>
		</ToolsExpanded.Provider>,
	);

test("a running group stays open and marks each line with its tool's status", () => {
	const html = render([tool("a", "ok"), tool("b", "error"), tool("c", "running")]);
	expect(html).toContain("Working");
	expect(html.match(/data-status="\w+"/g)).toEqual(['data-status="running"', 'data-status="error"', 'data-status="running"']);
	expect(html).toContain("summary a");
});

test("a finished group says what it did, counts its failures, and opens only when tools are expanded", () => {
	const finished = [tool("a", "ok"), tool("b", "error")];
	const closed = render(finished);
	expect(closed).toContain("Ran 2 commands");
	expect(closed).toContain(" · 2 tools");
	expect(closed).toContain(" · 1 failed");
	expect(closed).not.toContain("summary a");
	expect(render(finished, { expanded: true })).toContain("summary a");
	expect(render(finished, { from: 1_000, to: 134_000 })).toContain("Ran 2 commands · 2 min 13 s");
});

test("thinking shows as its own line unless hidden", () => {
	const entries = [thought, tool("a", "ok")];
	expect(render(entries, { expanded: true })).toContain("weighing options");
	const hidden = render(entries, { expanded: true, hideThinking: true });
	expect(hidden).not.toContain("weighing options");
	expect(hidden).toContain("summary a");
});

test("the row cache stays while its inputs are the same values and starts over when one changes", () => {
	const forks = new Map();
	const cache = rowCacheFor(null, [forks, null, false]);
	expect(rowCacheFor(cache, [forks, null, false])).toBe(cache);
	expect(rowCacheFor(cache, [new Map(), null, false])).not.toBe(cache);
	expect(rowCacheFor(cache, [forks, null, true])).not.toBe(cache);
	expect(rowCacheFor(cache, [forks, null])).not.toBe(cache);
});
