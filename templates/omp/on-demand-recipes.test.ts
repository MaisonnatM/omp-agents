import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Recipes only some sessions need left the system prompt for skills an agent reads when its task matches the skill's
// description. Each recipe below was in a prompt layer until 2026-12-18; it must stay in its skill and out of every layer,
// so a later cut cannot drop it and a later edit cannot paste it back into the prompt every session pays for.
const layers = ["agent/APPEND_SYSTEM.md", "agent/AGENTS.md", "maintainer/AGENTS.md"].map(rel => readFileSync(join(import.meta.dir, rel), "utf8"));
const moved: Record<string, string[]> = {
	"ui-sdk": ["pin one exact version", "data-slot", "release-age gate", "llms.txt", "web.css", "data.jsdelivr.com", "docs/components.md"],
	"this-machine": ["between 20000 and 39999", "lsof -nP", "point every browser", "full URL", "vitest --changed", "--testTimeout", "unexpected EOF"],
};

// The heavy.py rule stays in the prompt: the replay of 2026-12-22 used it in 7 of 16 cases before it moved to the
// this-machine skill, and in none after, since no case read that skill. Each layer needs it: a session loads only one.
for (const layer of ["agent/AGENTS.md", "maintainer/AGENTS.md"]) {
	test(`${layer} tells agents to run heavy commands through heavy.py`, () => {
		expect(readFileSync(join(import.meta.dir, layer), "utf8")).toContain("python3 ~/.omp/agent/scripts/heavy.py <command>");
	});
}

for (const [skill, recipes] of Object.entries(moved)) {
	test(`the ${skill} skill carries the recipes the system prompt no longer holds`, () => {
		const text = readFileSync(join(import.meta.dir, "agent/skills", skill, "SKILL.md"), "utf8");
		expect(text).toMatch(new RegExp(`^---\\nname: ${skill}\\ndescription: \\S.*\\n---\\n`));
		for (const recipe of recipes) {
			expect(text).toContain(recipe);
			for (const layer of layers) expect(layer).not.toContain(recipe);
		}
	});
}
