import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlanUsage } from "../../src/shared/models";
import { UsageList } from "./usage-menu";

const apiCredits: PlanUsage = { provider: "anthropic-api", name: "API credits", account: null, windows: [], extra: null, resetCredits: null };
const markupOf = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node).replaceAll("<!-- -->", "");

test("the usage list names why plan usage cannot be read and draws no plan rows", () => {
	const markup = markupOf(<UsageList usage={{ plans: [apiCredits], error: "omp not found" }} />);
	expect(markup).toContain("Cannot read plan usage: omp not found");
	expect(markup).not.toContain("API credits");
	expect(markup).not.toContain(`aria-label="Plan usage"`);
});

test("with plan usage not read yet, the usage list shows its note and no empty list", () => {
	const markup = markupOf(<UsageList usage={null} />);
	expect(markup).toContain("Checking plans…");
	expect(markup).not.toContain(`aria-label="Plan usage"`);
});
