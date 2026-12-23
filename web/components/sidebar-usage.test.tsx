import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlanUsage } from "../../src/shared/models";
import { SidebarUsage } from "./sidebar-usage";

const apiCredits: PlanUsage = { provider: "anthropic-api", name: "API credits", account: null, windows: [], extra: null, resetCredits: null };
const markupOf = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node).replaceAll("<!-- -->", "");

test("the sidebar's foot names why plan usage cannot be read and draws no gauges", () => {
	const markup = markupOf(<SidebarUsage usage={{ plans: [apiCredits], error: "omp not found" }} />);
	expect(markup).toContain("Cannot read plan usage: omp not found");
	expect(markup).not.toContain("API credits");
	expect(markup).not.toContain(`aria-label="Plan usage"`);
});

test("with plan usage not read yet, the sidebar's foot shows its note and no empty list", () => {
	const markup = markupOf(<SidebarUsage usage={null} />);
	expect(markup).toContain("Checking plans…");
	expect(markup).not.toContain(`aria-label="Plan usage"`);
});

test("a provider's gauge shows the account omp routes to, its first by priority that is not used up", () => {
	const account = (email: string, remaining: number, routing: PlanUsage["routing"]): PlanUsage => ({
		provider: "anthropic",
		name: "Anthropic",
		account: email,
		windows: [{ id: "7d", label: "7d", title: "7 Day", remaining, resetsAt: null, exhausted: remaining === 0 }],
		extra: null,
		resetCredits: null,
		routing,
	});
	const plans = [account("first@example.com", 0, { priority: 1, state: "exhausted" }), account("second@example.com", 0.48, { priority: 2, state: "eligible" }), account("third@example.com", 0.2, { priority: 3, state: "eligible" })];
	const markup = markupOf(<SidebarUsage usage={{ plans, error: null }} />);
	expect(markup).toContain("Anthropic usage, 3 accounts: Anthropic, second@example.com, 48% left");
});
