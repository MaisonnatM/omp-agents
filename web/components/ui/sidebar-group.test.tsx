import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SidebarGroup, SidebarGroupLabel } from "./sidebar-group";

const HIDDEN_BODY = /aria-hidden="true"[^>]*><div[^>]*><p>row<\/p>/;

/** A collapsible group whose label is wrapped, as the roster's workspace label sits in a context menu. */
function wrappedLabelHtml(open: boolean): string {
	return renderToStaticMarkup(
		<SidebarGroup
			collapsible
			open={open}
			headerActions={<button type="button">New session</button>}
			label={
				<span data-wrapper="">
					<SidebarGroupLabel>omp-agents</SidebarGroupLabel>
				</span>
			}
		>
			<p>row</p>
		</SidebarGroup>
	);
}

test("a wrapped label still folds the group's body and keeps its header actions", () => {
	const html = wrappedLabelHtml(false);
	expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>.*omp-agents/);
	expect(html).toMatch(HIDDEN_BODY);
	expect(html).toContain("New session");
});

test("an open group with a wrapped label shows its body", () => {
	const html = wrappedLabelHtml(true);
	expect(html).toContain('aria-expanded="true"');
	expect(html).not.toMatch(HIDDEN_BODY);
});
