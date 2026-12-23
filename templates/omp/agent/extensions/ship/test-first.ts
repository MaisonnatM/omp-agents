// The rules of a contract's `test_first`: the failing test is committed before the code, and the fix leaves it as committed.
import { type Contract, list } from "./stages";

/** One commit of the branch with the files it changes. */
export interface BranchCommit {
	sha: string;
	files: string[];
}

/** The commits of `git log --reverse --no-merges --format=%x00%h --name-only`, oldest first. */
export function parseBranchLog(stdout: string): BranchCommit[] {
	return stdout.split("\0").slice(1).map(chunk => {
		const [sha, ...files] = chunk.split("\n").map(line => line.trim()).filter(Boolean);
		return { sha, files };
	});
}

/** Whether `path` is a test file by its name or directory. */
export function isTestFile(path: string): boolean {
	return /(?:^|\/)(?:tests?|__tests__|spec)\/|[._-](?:test|spec)\.[^/]+$|(?:^|\/)test_[^/]+\.py$/.test(path);
}

/** Whether `path` is code, which a commit of a test written first leaves alone: neither a test file nor Markdown. */
export const isCode = (path: string) => !isTestFile(path) && !/\.mdx?$/i.test(path);

/**
 * Whether `path` is code on a branch whose contract's `test_first` is `test`: the one file `test` names, as its whole text or before a colon and words, is the
 * test whatever its name. A path `test` only mentions stays code, so words about the code to fix never exempt it.
 */
function isCodeBeside(test: string, path: string): boolean {
	const named = test.trim();
	return isCode(path) && named !== path && !named.startsWith(`${path}:`);
}

/** The paths of `commits` that `test_first` names, or `undefined` when it names none, as when it describes the test in words. */
function namedTests(test: string, commits: BranchCommit[]): string[] | undefined {
	const named = [...new Set(commits.flatMap(commit => commit.files))].filter(path => test.includes(path));
	return named.length > 0 ? named : undefined;
}

/**
 * Why a branch with a `test_first` contract may not go on, `refused` saying what is held back, or `undefined` when it may: a commit changing only the test
 * `test_first` names, or any test file when it names no path the branch changes, must come before the first commit changing code; Markdown is not code.
 */
export function testFirstRefusal(contract: Pick<Contract, "test_first">, commits: BranchCommit[], base: string, refused = "draft_pr is not recorded", again = "record draft_pr again"): string | undefined {
	const test = contract.test_first;
	if (!test) return undefined;
	const named = namedTests(test, commits);
	const isTest = named ? (path: string) => named.includes(path) : isTestFile;
	const changesCode = (commit: BranchCommit) => commit.files.some(path => isCodeBeside(test, path));
	const firstTest = commits.findIndex(commit => commit.files.some(isTest) && !changesCode(commit));
	const firstCode = commits.findIndex(changesCode);
	if (firstTest !== -1 && (firstCode === -1 || firstTest < firstCode)) return undefined;
	const tests = (named ?? [...new Set(commits.flatMap(commit => commit.files))].filter(isTestFile)).map(path => `\`${path}\``).join(", ");
	const found = firstCode === -1 || !tests
		? `no commit on this branch changes ${tests || "a test file"} on its own`
		: `${commits[firstCode].sha} changes code before any commit that changes only ${tests}`;
	return `${refused}: the contract's test_first is "${test}", but ${found}. A bug fix commits its failing test first, so the history shows the test failing before the fix. Run \`git reset --soft ${base}\`, commit only the test (\`git commit -m "<test subject>" -- <test file>\`), check that it fails, commit the rest, then ${again}.`;
}

/** An approved test: a test file and the last commit that changed it before the branch's first commit changing code. */
export interface ApprovedTest {
	path: string;
	sha: string;
}

/**
 * The tests a `test_first` contract approved on a branch: the test files of each commit before the first code commit that changes the test `test_first` names,
 * or any test file when it names no path the branch changes, as the last such commit left each; none while no commit changes code yet.
 */
export function approvedTests(contract: Pick<Contract, "test_first">, commits: BranchCommit[]): ApprovedTest[] {
	const test = contract.test_first;
	if (!test) return [];
	const firstCode = commits.findIndex(commit => commit.files.some(path => isCodeBeside(test, path)));
	if (firstCode === -1) return [];
	const named = namedTests(test, commits);
	const approved = new Map<string, string>();
	for (const commit of commits.slice(0, firstCode)) {
		if (named && !commit.files.some(path => named.includes(path))) continue;
		for (const path of commit.files) if (isTestFile(path) || named?.includes(path)) approved.set(path, commit.sha);
	}
	return [...approved].map(([path, sha]) => ({ path, sha }));
}

/** Why a branch may not go on, `refused` saying what is held back, while `edited`, approved tests whose content now differs from the commit that approved them, is not empty. */
export function approvedTestRefusal(edited: ApprovedTest[], refused = "draft_pr is not recorded", again = "record draft_pr again"): string | undefined {
	if (edited.length === 0) return undefined;
	const restore = edited.map(({ path, sha }) => `\`git checkout ${sha} -- ${path}\``).join(", ");
	return `${refused}: the branch changes ${list(edited.map(({ path }) => path))} after the commit that wrote it first, as the contract's test_first asks, so the test the fix is judged by is no longer the one that failed before it. A fix may not change the test that judges it. Put the test back (${restore}), commit, then ${again}. If the test itself is wrong, stop and ask the user: changing it is a new plan, reviewed apart from the fix.`;
}

/** Given a commit and paths, the paths whose content at the branch's tip differs from that commit, or `undefined` when git could not tell. */
export type ChangedSince = (sha: string, paths: string[]) => Promise<string[] | undefined>;

/**
 * Why a branch with a `test_first` contract may not go on: its commits' order, as `testFirstRefusal` decides, or an approved test changed since, as
 * `approvedTestCheck` decides.
 */
export async function testFirstCheck(contract: Pick<Contract, "test_first">, commits: BranchCommit[], base: string, changedSince: ChangedSince, refused = "draft_pr is not recorded", again = "record draft_pr again"): Promise<string | undefined> {
	return testFirstRefusal(contract, commits, base, refused, again) ?? (await approvedTestCheck(contract, commits, changedSince, refused, again));
}

/**
 * Why a branch may not go on while a later commit of its own, `commits` leaving merges out, changed an approved test and `changedSince` finds the tip's content
 * still differs from the commit that approved it; a change a merge of the base brought in is the base's, not the fix's.
 */
export async function approvedTestCheck(contract: Pick<Contract, "test_first">, commits: BranchCommit[], changedSince: ChangedSince, refused = "draft_pr is not recorded", again = "record draft_pr again"): Promise<string | undefined> {
	const bySha = new Map<string, ApprovedTest[]>();
	for (const test of approvedTests(contract, commits)) {
		const later = commits.slice(commits.findIndex(commit => commit.sha === test.sha) + 1);
		if (later.some(commit => commit.files.includes(test.path))) bySha.set(test.sha, [...(bySha.get(test.sha) ?? []), test]);
	}
	const edited: ApprovedTest[] = [];
	for (const [sha, tests] of bySha) {
		const changed = await changedSince(sha, tests.map(test => test.path));
		if (changed === undefined) return `${refused}: git could not compare the approved test ${list(tests.map(test => test.path))} with ${sha}, so a change to the test that judges the fix cannot be ruled out. Fix the checkout's git state, then ${again}.`;
		edited.push(...tests.filter(test => changed.includes(test.path)));
	}
	return approvedTestRefusal(edited, refused, again);
}
