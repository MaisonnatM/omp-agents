/** The `ui-sdk-only` rule: the page reaches Radix, Base UI, cmdk, and the native select only through web/components/ui/. */
import { type Finding, lineAt, type Rule } from "../rule";

const PRIMITIVE_IMPORT = /\b(?:from|import)\s*\(?\s*(["'`])(@radix-ui\/[^"'`]*|@base-ui-components\/[^"'`]*|cmdk)\1/g;
const NATIVE_SELECT = /<select(?![\w.-])/g;

export const uiSdkOnly: Rule = {
	id: "ui-sdk-only",
	why: "Dialogs, menus, and choice lists use the UI SDK components in web/components/ui/, not Radix, Base UI, cmdk, or the browser's <select>.",
	appliesTo: path => /^web\/.*\.tsx?$/.test(path) && !path.startsWith("web/components/ui/") && !/\.test\.tsx?$/.test(path),
	check(source) {
		const found: Finding[] = [];
		for (const match of source.matchAll(PRIMITIVE_IMPORT)) found.push({ line: lineAt(source, match.index), message: `imports ${match[2]} directly; use the component in web/components/ui/` });
		for (const match of source.matchAll(NATIVE_SELECT)) found.push({ line: lineAt(source, match.index), message: "native <select>; use Select from web/components/ui/select.tsx" });
		return found;
	},
};
