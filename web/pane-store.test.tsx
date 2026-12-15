import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { View } from "../src/shared/sessions";
import type { Item } from "../src/shared/transcript";
import { applyPaneMessage, paneItemsOf, retainPanes, shownViews, usePaneLoaded, useTranscript, withAppends } from "./pane-store";

const view = (instanceId: string): View => ({ kind: "live", instanceId, agentId: null });

function Probe({ view: shown }: { view: View }) {
	const items = useTranscript(shown);
	const loaded = usePaneLoaded(shown);
	return <span>{loaded ? items.length : "empty"}</span>;
}

function Transcript({ view: shown }: { view: View }) {
	const items = useTranscript(shown);
	const loaded = usePaneLoaded(shown);
	return <span>{`${items.map(item => item.id).join(",")} ${loaded ? "loaded" : "waiting"}`}</span>;
}

describe("pane store", () => {
	test("a message for a view the page does not show changes nothing", () => {
		const shown = view("shown");
		const hidden = view("hidden");
		retainPanes([shown]);
		applyPaneMessage({ t: "items", view: hidden, reset: true, items: [], removed: [] });
		expect(renderToStaticMarkup(<Probe view={hidden} />)).toBe("<span>empty</span>");
		applyPaneMessage({ t: "items", view: shown, reset: true, items: [], removed: [] });
		expect(renderToStaticMarkup(<Probe view={shown} />)).toBe("<span>0</span>");
	});

	test("a view shown again draws its last transcript until the server's reset, and only the last views that left keep theirs", () => {
		const a = view("again-a");
		const notice = (id: string) => ({ id, kind: "notice", level: "info", text: id }) as const;
		retainPanes([a]);
		applyPaneMessage({ t: "items", view: a, reset: true, items: [notice("old-1"), notice("old-2")], removed: [] });
		retainPanes([view("again-b")]);
		retainPanes([a]);
		expect(renderToStaticMarkup(<Transcript view={a} />)).toBe("<span>old-1,old-2 waiting</span>");
		expect(paneItemsOf(a)).toBeNull();
		applyPaneMessage({ t: "items", view: a, reset: true, items: [notice("new")], removed: [] });
		expect(renderToStaticMarkup(<Transcript view={a} />)).toBe("<span>new loaded</span>");
		expect(paneItemsOf(a)?.map(item => item.id)).toEqual(["new"]);
		for (let index = 0; index < 9; index++) retainPanes([view(`again-${index}`)]);
		retainPanes([a]);
		expect(renderToStaticMarkup(<Transcript view={a} />)).toBe("<span> waiting</span>");
	});
});

describe("shown views", () => {
	test("a view stays streamed until the last component showing it leaves, whatever object each one passed", () => {
		const views = shownViews();
		views.change(view("a"), 1);
		views.change(view("a"), 1);
		views.change(view("b"), 1);
		expect(views.snapshot()).toEqual([view("a"), view("b")]);
		views.change(view("a"), -1);
		expect(views.snapshot()).toEqual([view("a"), view("b")]);
		views.change(view("a"), -1);
		expect(views.snapshot()).toEqual([view("b")]);
	});

	test("the list keeps its identity between changes, so the page resends watch only when it changes", () => {
		const views = shownViews();
		views.change(view("a"), 1);
		const first = views.snapshot();
		expect(views.snapshot()).toBe(first);
		let heard = 0;
		views.subscribe(() => heard++);
		views.change(view("b"), 1);
		expect(views.snapshot()).not.toBe(first);
		expect(heard).toBe(1);
	});
});

describe("withAppends", () => {
	test("adds streamed text to the item it follows, and drops an append that does not line up", () => {
		const items: Item[] = [{ id: "a", kind: "assistant", text: "he", streaming: true, suggestions: [], entryId: null }];
		expect(withAppends([...items], [{ id: "a", from: 2, text: "llo" }])[0]).toMatchObject({ text: "hello" });
		expect(withAppends([...items], [{ id: "a", from: 5, text: "!" }])[0]).toBe(items[0]);
		let missed = 0;
		withAppends([...items], [{ id: "a", from: 5, text: "!" }], () => missed++);
		expect(missed).toBe(1);
	});
});
