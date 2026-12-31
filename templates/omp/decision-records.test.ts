import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changedFiles, DecisionNotes, governing, parseRecord, RecordCache } from "./agent/extensions/decision-records/records";

const roots: string[] = [];
afterAll(() => { for (const dir of roots) rmSync(dir, { recursive: true, force: true }); });

const record = (status: string, governs: string[], title: string) => `---\nstatus: ${status}\ndate: 2026-12-01\ngoverns:\n${governs.map(glob => `  - ${glob}\n`).join("")}---\n\n# ${title}\n\nBody.\n`;

/** A repository of the test's own with three records: two accepted, one superseded that would match everything under `web/`. */
function repo(): string {
	const root = mkdtempSync(join(tmpdir(), "decision-records-"));
	roots.push(root);
	mkdirSync(join(root, ".git"));
	mkdirSync(join(root, "docs/decisions"), { recursive: true });
	writeFileSync(join(root, "docs/decisions/2026-12-01-inbox-keys.md"), record("accepted", ["web/shortcuts.ts", "web/components/inbox/**"], "Inbox keys are global"));
	writeFileSync(join(root, "docs/decisions/2026-12-02-server-owns-work.md"), record("accepted", ["src/**/*.ts", "web/components/inbox/list.tsx"], "The server owns the work"));
	writeFileSync(join(root, "docs/decisions/2026-11-01-old-web.md"), record("superseded", ["web/**"], "Old web rule"));
	writeFileSync(join(root, "docs/decisions/README.md"), "# Decisions\n");
	return root;
}

describe("decision records", () => {
	test("a file matches only the accepted records whose globs cover it", () => {
		const records = new RecordCache().at(repo());
		expect(records.map(r => r.name).sort()).toEqual(["2026-11-01-old-web", "2026-12-01-inbox-keys", "2026-12-02-server-owns-work"]);
		expect(governing(records, "web/components/inbox/row.tsx").map(r => r.name)).toEqual(["2026-12-01-inbox-keys"]);
		expect(governing(records, "web/components/inbox/list.tsx").map(r => r.name).sort()).toEqual(["2026-12-01-inbox-keys", "2026-12-02-server-owns-work"]);
		expect(governing(records, "web/app.tsx")).toEqual([]);
		expect(governing(records, "src/deep/a.ts").map(r => r.name)).toEqual(["2026-12-02-server-owns-work"]);
	});

	test("a record without frontmatter or governs governs nothing, and its title falls back to its name", () => {
		const bare = parseRecord("docs/decisions/x.md", "no frontmatter");
		expect(bare).toMatchObject({ name: "x", title: "x", status: null, governs: [] });
		expect(parseRecord("docs/decisions/y.md", "---\nstatus: accepted\ngoverns: web/a.ts\n---\n# Y\n").governs.map(glob => glob.match("web/a.ts"))).toEqual([true]);
	});

	test("the note names each governing record once per session and each file once", () => {
		const root = repo();
		const notes = new DecisionNotes();
		expect(notes.note([join(root, "web/components/inbox/list.tsx")])).toBe(
			[
				"Decision records covering web/components/inbox/list.tsx:",
				"- Inbox keys are global (docs/decisions/2026-12-01-inbox-keys.md)",
				"- The server owns the work (docs/decisions/2026-12-02-server-owns-work.md)",
				"Read them before changing the behavior they cover; to change a decision, write a new record that supersedes it rather than contradicting it.",
			].join("\n"),
		);
		// Both records were announced, so another file they govern gets no note.
		expect(notes.note([join(root, "web/shortcuts.ts"), join(root, "src/a.ts")])).toBeUndefined();
		expect(notes.note([join(root, "web/app.tsx")])).toBeUndefined();
	});

	test("a file already checked is not checked again, even after a record starts covering it", () => {
		const root = repo();
		const notes = new DecisionNotes();
		expect(notes.note([join(root, "web/app.tsx")])).toBeUndefined();
		writeFileSync(join(root, "docs/decisions/2026-12-03-app.md"), record("accepted", ["web/app.tsx", "web/main.tsx"], "App shell"));
		utimesSync(join(root, "docs/decisions"), new Date(), new Date(Date.now() + 5_000));
		expect(notes.note([join(root, "web/app.tsx")])).toBeUndefined();
		// The added record is read once the directory's mtime moved.
		expect(notes.note([join(root, "web/main.tsx")])).toBe(
			[
				"Decision records covering web/main.tsx:",
				"- App shell (docs/decisions/2026-12-03-app.md)",
				"Read them before changing the behavior they cover; to change a decision, write a new record that supersedes it rather than contradicting it.",
			].join("\n"),
		);
	});

	test("a repository without records, or a file outside git, gets no note", () => {
		const root = mkdtempSync(join(tmpdir(), "decision-records-none-"));
		roots.push(root);
		mkdirSync(join(root, ".git"));
		expect(new DecisionNotes().note([join(root, "web/a.ts")])).toBeUndefined();
	});

	test("the changed files of edit, write, and ast_edit calls", () => {
		const root = repo();
		writeFileSync(join(root, "a.ts"), "");
		mkdirSync(join(root, "src"));
		expect(changedFiles("write", { path: "web/a.ts" }, root)).toEqual([join(root, "web/a.ts")]);
		// omp lists the files of an edit itself, whatever the edit's format.
		expect(changedFiles("edit", { input: "@@:open web/b.ts\n@@:open web/c.ts", paths: [join(root, "web/b.ts"), "web/c.ts"] }, root)).toEqual([join(root, "web/b.ts"), join(root, "web/c.ts")]);
		expect(changedFiles("ast_edit", { paths: ["a.ts", "src", "src/**/*.ts", "missing.ts"] }, root)).toEqual([join(root, "a.ts")]);
		expect(changedFiles("write", { path: "local://note.md" }, root)).toEqual([]);
	});
});
