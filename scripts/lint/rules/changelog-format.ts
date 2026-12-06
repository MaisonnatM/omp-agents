import type { Finding, Rule } from "../rule";

/** A token with a `/` and a dot extension, such as `web/globals.css` or `src/app.ts`. */
const FILE_PATH = /(?<![\w:])[\w.@-]*\/[\w./@-]*\.[A-Za-z][\w]{0,5}(?![\w])/;

/** Why a changelog bullet breaks the format CODING_STANDARDS.md states, or null when it holds. */
function problem(line: string): string | null {
	if (!line.startsWith("- ")) return "each line is one `- ` bullet on one line";
	if (line.includes("`")) return "no backticks; write plain text";
	if (/\[[^\]]*\]\([^)]*\)|https?:\/\//.test(line)) return "no links; name the thing by the words on screen";
	if (/(?<![\w&])#\d+\b/.test(line)) return "no pull request or issue numbers";
	if (FILE_PATH.test(line)) return "no file paths; name things by the words on screen";
	if (!line.trimEnd().endsWith(".")) return "end the line with a period";
	return null;
}

/**
 * Rules cannot see which lines a change added, so this checks every bullet in the newest day's section, the one a change adds to.
 * The union merge driver can repeat a day heading, so every section with the newest date counts.
 */
export const changelogFormat: Rule = {
	id: "changelog-format",
	why: "Write each CHANGELOG.md line as one plain `- ` bullet that ends with a period, with no backticks, links, pull request numbers, or file paths; see the Changelog section of CODING_STANDARDS.md.",
	appliesTo: path => path === "CHANGELOG.md",
	check(source) {
		const findings: Finding[] = [];
		let newest: string | null = null;
		let inNewest = false;
		for (const [i, line] of source.split("\n").entries()) {
			const heading = /^## (\d{4}-\d{2}-\d{2})\s*$/.exec(line);
			if (heading) {
				newest ??= heading[1] ?? null;
				inNewest = heading[1] === newest;
			} else if (line.startsWith("#")) {
				inNewest = false;
			} else if (inNewest && line.trim() !== "") {
				const found = problem(line);
				if (found) findings.push({ line: i + 1, message: found });
			}
		}
		return findings;
	},
};
