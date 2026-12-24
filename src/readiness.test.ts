import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blobId, INSTALLED_RECORD, planKitFiles } from "../templates/omp/install";
import { editedKitFiles, linkedPstackSkills } from "./readiness";

const dirs: string[] = [];

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** omp's plugins directory with its registry path, and pstack's skills in the plugin cache. */
function plugins(): { registry: string; links: string; skill: (name: string, withSkillFile?: boolean) => string } {
	const root = mkdtempSync(join(tmpdir(), "omp-agents-readiness-"));
	dirs.push(root);
	const skill = (name: string, withSkillFile = true): string => {
		const dir = join(root, "cache", "pstack", name);
		mkdirSync(dir, { recursive: true });
		if (withSkillFile) writeFileSync(join(dir, "SKILL.md"), `# ${name}\n`);
		return dir;
	};
	return { registry: join(root, "installed_plugins.json"), links: join(root, "pstack-skills"), skill };
}

test("only the kit file you edited is listed, with the kit's lines it lacks", () => {
	const root = mkdtempSync(join(tmpdir(), "omp-agents-readiness-"));
	dirs.push(root);
	const kit = join(root, "kit");
	const agentDir = join(root, "home");
	mkdirSync(join(kit, "agent"), { recursive: true });
	mkdirSync(agentDir);
	const kitText = "# Rules\n\nFirst.\nSecond.\nThird.\n";
	for (const name of ["edited.md", "reordered.md", "untouched.md"]) writeFileSync(join(kit, "agent", name), kitText);
	writeFileSync(join(agentDir, "edited.md"), "# Rules\r\n\r\nMine.\r\nSecond.\r\n");
	writeFileSync(join(agentDir, "reordered.md"), "# Rules\nThird.\nSecond.\nFirst.\nMine.\n");
	// What the last install wrote, behind the kit since: the next update brings it up to date.
	writeFileSync(join(agentDir, "untouched.md"), "# Rules\n");
	writeFileSync(join(agentDir, INSTALLED_RECORD), JSON.stringify({ maintainer: false, files: { "untouched.md": blobId("# Rules\n") } }));
	expect(editedKitFiles(planKitFiles(kit, agentDir).files)).toEqual([{ path: join(agentDir, "edited.md"), missing: ["First.", "Third."] }]);
});

test("no pstack-skills directory beside the registry counts no skills", () => {
	expect(linkedPstackSkills(plugins().registry)).toBe(0);
});

test("only links whose skill still has its SKILL.md count", () => {
	const { registry, links, skill } = plugins();
	mkdirSync(links);
	// Junctions, which pstack links on Windows, where a symlink needs Developer Mode; elsewhere the type is ignored.
	symlinkSync(skill("arena"), join(links, "arena"), "junction");
	symlinkSync(skill("technical-writing"), join(links, "technical-writing"), "junction");
	symlinkSync(skill("gone", false), join(links, "gone"), "junction");
	symlinkSync(join(links, "..", "cache", "pstack", "never-existed"), join(links, "dangling"), "junction");
	mkdirSync(join(links, "copied"));
	writeFileSync(join(links, "copied", "SKILL.md"), "# copied\n");
	expect(linkedPstackSkills(registry)).toBe(2);
});
