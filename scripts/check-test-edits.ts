/**
 * Fails a landing that edits or deletes a test the base already had, unless a commit in the range says why on a
 * `test-change: <reason>` line. With `--commit-msg <file>`, the `commit-msg` hook runs the same check on the commit
 * being made: the branch since its merge base with `origin/main` plus the staged files, with that commit's message.
 */

const TEST_FILE = /\.test\.tsx?$|(^|\/)(__tests__|tests)\//;
const REASON = /^test-change:[ \t]*\S/m;

function git(repo: string, args: string[]): string {
	const done = Bun.spawnSync(["git", "-C", repo, ...args]);
	if (done.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${done.stderr.toString().trim()}`);
	return done.stdout.toString();
}

type EditedTest = { path: string; change: "modified" | "deleted" };

/** The tests `git diff <diff>` shows modified or deleted, or none when `messages()` carries a `test-change:` line. */
function editedIn(repo: string, diff: string[], messages: () => string): EditedTest[] {
	// `--no-renames` reports a moved test as the deletion of its old path.
	const fields = git(repo, ["diff", "--name-status", "--no-renames", "-z", ...diff]).split("\0");
	const edited: EditedTest[] = [];
	for (let i = 0; i + 1 < fields.length; i += 2) {
		const status = fields[i]!;
		const path = fields[i + 1]!;
		if (status === "A" || !TEST_FILE.test(path)) continue;
		edited.push({ path, change: status === "D" ? "deleted" : "modified" });
	}
	return edited.length === 0 || REASON.test(messages()) ? [] : edited;
}

/** The tests that existed at `base` and that `base..head` modifies or deletes, or none when a commit in the range carries a `test-change:` line. */
export function editedTests(repo: string, base: string, head = "HEAD"): EditedTest[] {
	return editedIn(repo, [base, head], () => git(repo, ["log", "--format=%B", `${base}..${head}`]));
}

/** {@link editedTests} for the commit being made: `base` against the staged files, with `message` as one more commit message. */
export function stagedEditedTests(repo: string, base: string, message: string): EditedTest[] {
	return editedIn(repo, ["--cached", base], () => `${git(repo, ["log", "--format=%B", `${base}..HEAD`])}\n${message}`);
}

/** The base the `commit-msg` hook checks against, or `null` for a merge, whose branch was checked when its commits were made, or with no `origin/main` or no commit yet. */
function commitBase(repo: string): string | null {
	const run = (args: string[]) => Bun.spawnSync(["git", "-C", repo, ...args]);
	if (run(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).exitCode === 0) return null;
	const base = run(["merge-base", "origin/main", "HEAD"]);
	return base.exitCode === 0 ? base.stdout.toString().trim() : null;
}

if (import.meta.main) {
	const hook = process.argv[2] === "--commit-msg";
	const base = hook ? commitBase(process.cwd()) : (process.argv[2] ?? process.env.LAND_BASE);
	if (hook && !base) process.exit(0);
	if (!base) {
		console.error("Usage: bun scripts/check-test-edits.ts <base>, or set LAND_BASE; or --commit-msg <message file>.");
		process.exit(2);
	}
	const edited = hook ? stagedEditedTests(process.cwd(), base, await Bun.file(process.argv[3]!).text()) : editedTests(process.cwd(), base);
	for (const { path, change } of edited) console.error(`ERROR: ${path} existed at ${base.slice(0, 12)} and was ${change}.`);
	if (edited.length > 0) {
		console.error("A test that already passed guards behavior; change it only when that behavior changed on purpose, never to make a failing check pass.");
		console.error(hook ? "Fix, if the change is intended: add a line that starts with `test-change: <reason>` at column 0, not as a `- ` bullet, to this commit's message." : "Fix, if the change is intended: add a line that starts with `test-change: <reason>` at column 0, not as a `- ` bullet, to a commit message in this range, such as with `git commit --amend`.");
		console.error("Or leave the existing test alone and put new tests in a new *.test.ts file, which this check does not count.");
		process.exit(1);
	}
}
