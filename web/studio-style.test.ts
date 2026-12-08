import { describe, expect, test } from "bun:test";
import { PAGE_STYLE_PROBE, type PageStyleCounts, pageStyleSample, withStyleGuide } from "./studio-style";

const counts = (part: Partial<PageStyleCounts>): PageStyleCounts => ({
	text: {},
	background: {},
	border: {},
	radius: {},
	family: {},
	size: {},
	weight: {},
	svgClass: {},
	svgSize: {},
	svgStroke: {},
	...part,
});

describe("pageStyleSample", () => {
	test("lists each color once, most used first, noting what it colors", () => {
		const sample = pageStyleSample(
			counts({
				text: { "rgb(17, 24, 39)": 40, "rgb(37, 99, 235)": 3 },
				background: { "rgb(255, 255, 255)": 120, "rgba(0, 0, 0, 0)": 500, "rgb(37, 99, 235)": 4 },
				border: { "rgb(229, 231, 235)": 12 },
			}),
		);
		expect(sample.colors).toEqual([
			{ value: "#ffffff", note: "background" },
			{ value: "#111827", note: "text" },
			{ value: "#e5e7eb", note: "border" },
			{ value: "#2563eb", note: "background, text" },
		]);
	});

	test("type and radius merge equal values, and icon fonts list as icons, not type", () => {
		const sample = pageStyleSample(
			counts({
				radius: { "0px": 300, "8px": 20, "7.8px": 5, "9999px": 2 },
				family: { '"Inter", sans-serif': 50, "Inter, system-ui": 10, "Material Symbols Outlined": 6 },
				size: { "14px": 30, "13.5px": 4, "20px": 2 },
				weight: { "400": 40, "600": 9 },
				svgClass: { "lucide lucide-search": 8, "(none)": 2 },
				svgSize: { "16px": 9, "20px": 1 },
				svgStroke: { "2": 8 },
			}),
		);
		expect(sample.radii.map(entry => entry.value)).toEqual(["8px", "9999px"]);
		expect(sample.fonts).toEqual([{ value: "Inter" }]);
		expect(sample.sizes.map(entry => entry.value)).toEqual(["14px", "20px"]);
		expect(sample.weights.map(entry => entry.value)).toEqual(["400", "600"]);
		expect(sample.icons).toEqual([{ value: "Lucide", note: "16px, stroke 2" }, { value: "Material Symbols" }, { value: "Inline SVG", note: "16px, stroke 2" }]);
	});

	test("an answer that is no probe's, as from a page off this computer, shows nothing", () => {
		for (const answer of [null, "nope", { text: {} }, counts({ text: { red: "many" as unknown as number } })]) expect(Object.values(pageStyleSample(answer)).flat()).toEqual([]);
	});
});

test("the probe runs on its own source text in the page and counts visible elements' computed styles", () => {
	class FakeNode {
		static TEXT_NODE = 3;
	}
	class FakeSVGElement {}
	const style = (part: Record<string, string>) => ({ visibility: "visible", opacity: "1", color: "", fontFamily: "", fontSize: "", fontWeight: "", backgroundColor: "rgba(0, 0, 0, 0)", borderTopWidth: "0px", borderTopColor: "", borderTopLeftRadius: "0px", ...part });
	const element = (box: { width: number; height: number }, computed: Record<string, string>, text = "") => ({
		box,
		computed,
		getBoundingClientRect: () => box,
		childNodes: text ? [{ nodeType: 3, textContent: text }] : [],
	});
	const svg = Object.assign(new FakeSVGElement(), {
		tagName: "svg",
		computed: style({}),
		getBoundingClientRect: () => ({ width: 16, height: 16 }),
		getAttribute: (name: string) => ({ class: "lucide lucide-x", "stroke-width": "2" })[name] ?? null,
		querySelector: () => null,
	});
	const elements = [
		element({ width: 1000, height: 800 }, style({ backgroundColor: "rgb(255, 255, 255)" })),
		element({ width: 100, height: 20 }, style({ color: "rgb(17, 24, 39)", fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: "400", borderTopWidth: "1px", borderTopColor: "rgb(229, 231, 235)", borderTopLeftRadius: "8px" }), "Users"),
		element({ width: 0, height: 0 }, style({ color: "rgb(255, 0, 0)" }), "hidden"),
		svg,
	];
	const run = new Function("document", "getComputedStyle", "SVGElement", "Node", `return ${PAGE_STYLE_PROBE};`);
	const answer = run({ body: { querySelectorAll: () => elements } }, (each: { computed: unknown }) => each.computed, FakeSVGElement, FakeNode);
	expect(pageStyleSample(answer)).toEqual({
		colors: [
			{ value: "#ffffff", note: "background" },
			{ value: "#111827", note: "text" },
			{ value: "#e5e7eb", note: "border" },
		],
		radii: [{ value: "8px" }],
		fonts: [{ value: "Inter" }],
		sizes: [{ value: "14px" }],
		weights: [{ value: "400" }],
		icons: [{ value: "Lucide", note: "16px, stroke 2" }],
	});
});

test("withStyleGuide adds the guide and its path to a take prompt, and nothing for an empty guide", () => {
	const prompt = withStyleGuide("Studio: make 5 design takes.", "/studio", "# Style\n\n## Colors\n- #2563eb\n");
	expect(prompt).toStartWith("Studio: make 5 design takes.\n\nThe app's style guide, `/studio/style.md`");
	expect(prompt).toEndWith("<style-guide>\n# Style\n\n## Colors\n- #2563eb\n</style-guide>");
	expect(withStyleGuide("Studio: improve.", "/studio", "  \n")).toBe("Studio: improve.");
	expect(withStyleGuide("Studio: improve.", "/studio", null)).toBe("Studio: improve.");
});
