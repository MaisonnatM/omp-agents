import { describe, expect, test } from "bun:test";
import { emptyKnown, emptySample, mergeStyle, normalizeColor, normalizeLength, STYLE_INTRO, type StyleSample, takeStyleSample } from "./studio-style";

const sample = (part: Partial<StyleSample>): StyleSample => ({ ...emptySample(), ...part });

describe("normalizeColor", () => {
	test("hex and rgb colors list as lowercase #rrggbb, with alpha only when not opaque", () => {
		expect(normalizeColor("#ABC")).toBe("#aabbcc");
		expect(normalizeColor("#2563EBff")).toBe("#2563eb");
		expect(normalizeColor("rgb(37, 99, 235)")).toBe("#2563eb");
		expect(normalizeColor("rgba(0, 0, 0, 0.5)")).toBe("#00000080");
		expect(normalizeColor("rgb(255 255 255 / 50%)")).toBe("#ffffff80");
		expect(normalizeColor("oklch(0.6  0.2 250)")).toBe("oklch(0.6 0.2 250)");
	});

	test("a transparent color or no color is none", () => {
		for (const css of ["transparent", "rgba(0, 0, 0, 0)", "#0000", "#12345600", "oklch(0.5 0.1 20 / 0)", "currentcolor", "red", "#12345"]) expect(normalizeColor(css)).toBeNull();
	});
});

test("normalizeLength reads px and rem as whole px, keeps a percent, and drops zero and calc()", () => {
	expect(normalizeLength("7.6px")).toBe("8px");
	expect(normalizeLength("0.5rem 0 0 0.5rem")).toBe("8px");
	expect(normalizeLength("50%")).toBe("50%");
	expect(normalizeLength("0px")).toBeNull();
	expect(normalizeLength("calc(1rem + 2px)")).toBeNull();
});

describe("mergeStyle", () => {
	const first = sample({ colors: [{ value: "#111827", note: "text" }, { value: "#ffffff", note: "background" }], radii: [{ value: "8px" }] });

	test("a Studio's first sample starts from the intro, one section per category it shows", () => {
		const merged = mergeStyle(null, emptyKnown(), first);
		expect(merged.markdown).toBe(`${STYLE_INTRO}\n## Colors\n- #111827 (text)\n- #ffffff (background)\n\n## Corner radius\n- 8px\n`);
		expect(merged.known.colors).toEqual(["#111827", "#ffffff"]);
		expect(merged.added).toBe(3);
	});

	test("new values go at the end of their section; the user's edits stay and a value they deleted never comes back", () => {
		const start = mergeStyle(null, emptyKnown(), first);
		// The user rewords a line, deletes another, and adds a note of their own.
		const edited = start.markdown.replace("- #111827 (text)", "- #111827 ink, body text only").replace("- #ffffff (background)\n", "").concat("\nPrefer dense tables.\n");
		const next = mergeStyle(edited, start.known, sample({ colors: [{ value: "#FFFFFF" }, { value: "#2563eb", note: 'kept take "Cards"' }], radii: [{ value: "8px" }, { value: "12px" }] }));
		expect(next.markdown).toBe(`${STYLE_INTRO}\n## Colors\n- #111827 ink, body text only\n- #2563eb (kept take "Cards")\n\n## Corner radius\n- 8px\n- 12px\n\nPrefer dense tables.\n`);
		expect(next.added).toBe(2);
	});

	test("a section the user removed comes back at the end, holding only values never seen", () => {
		const start = mergeStyle(null, emptyKnown(), first);
		const withoutRadius = start.markdown.replace("## Corner radius\n- 8px\n", "");
		expect(mergeStyle(withoutRadius, start.known, sample({ radii: [{ value: "8px" }, { value: "4px" }] })).markdown.endsWith("## Corner radius\n- 4px\n")).toBe(true);
	});

	test("a sample with nothing new adds nothing, and a guide the user emptied gets no intro", () => {
		const start = mergeStyle(null, emptyKnown(), first);
		expect(mergeStyle(start.markdown, start.known, first)).toMatchObject({ markdown: start.markdown, added: 0 });
		expect(mergeStyle("", start.known, sample({ fonts: [{ value: "Inter" }] })).markdown).toBe("## Font families\n- Inter\n");
	});
});

describe("takeStyleSample", () => {
	test("reads only the take's CSS, most used first, noting the kept take", () => {
		const html = `<!doctype html><html><head><title>Cards</title><style>
			:root { --brand: #2563EB; }
			body { font-family: "Inter", system-ui, sans-serif; color: #111827; font-size: 0.875rem; font-weight: normal; }
			.card { border-radius: 12px; background: #fff; border: 1px solid rgb(229, 231, 235); }
			.pill { border-radius: 9999px; color: #2563eb; font-weight: 600; font-size: 14px }
			.icon { font-family: 'Material Symbols Outlined'; }
		</style></head><body><p>Order #123456 shipped</p><div style="border-radius: 12px; color: #2563eb"></div></body></html>`;
		const result = takeStyleSample(html, "Cards");
		const values = (key: keyof StyleSample) => result[key].map(entry => entry.value);
		expect(values("colors")).toEqual(["#2563eb", "#111827", "#e5e7eb", "#ffffff"]);
		expect(values("radii")).toEqual(["12px", "9999px"]);
		expect(values("fonts")).toEqual(["Inter"]);
		expect(values("sizes")).toEqual(["14px"]);
		expect(values("weights")).toEqual(["400", "600"]);
		expect(values("icons")).toEqual(["Material Symbols"]);
		expect(result.colors[0]!.note).toBe('kept take "Cards"');
	});

	test("a take drawing its own SVG icons lists them as inline SVG", () => {
		expect(takeStyleSample('<svg viewBox="0 0 16 16" stroke="#333"><path d="M1 1"/></svg>', "Plain").icons).toEqual([{ value: "Inline SVG", note: 'kept take "Plain"' }]);
	});
});
