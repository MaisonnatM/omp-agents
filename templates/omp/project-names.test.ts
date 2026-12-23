import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Every session loads the kit's prompts, whatever repository it runs in, so a rule or an example about one project
// belongs in that project's memory. See docs/decisions/2026-12-23-keep-a-repositorys-words-and-rules-in-its-project-memory.md.
const PROJECT_NAMES = /yampa|zombie-waves|widget-sdk/i;

test("no prompt, skill, doc, or extension of the kit names one of the maintainer's other projects", () => {
	const files = ["agent", "maintainer"].flatMap(folder => [...new Bun.Glob("**/*.{md,ts}").scanSync({ cwd: join(import.meta.dir, folder) })].map(file => join(folder, file)));
	expect(files).toContain(join("agent", "AGENTS.md"));
	const named = files.flatMap(file =>
		readFileSync(join(import.meta.dir, file), "utf8")
			.split("\n")
			.flatMap((line, index) => (PROJECT_NAMES.test(line) ? [`${file}:${index + 1}`] : [])),
	);
	expect(named).toEqual([]);
});
