import { PROOF_CONFIG, proofFilesOf, proofMixRefusal } from "../ship/checks";
import { shipContract } from "../ship/contract";
import { approvedTestCheck, parseBranchLog } from "../ship/test-first";

/** An entry of the session's branch that may record a ship state. */
export type ShipEntry = Parameters<typeof shipContract>[0][number];

/** Runs `git args` in the checkout landing: its exit code, its whole stdout, and the end of its stderr. */
export type GitRun = (args: string[]) => Promise<{ code: number | null; stdout: string; stderr: string }>;

/**
 * Why `branch` may not land on `base` at `tip`: it changes a file that judges it, as the target's `.omp` files name them, together with code; or the session's
 * ship contract, from `entries`, names in its `test_first` a test the branch changes, and a commit of the branch changes that test after its code.
 */
export async function judgesReason(git: GitRun, base: string, tip: string, branch: string, entries: readonly ShipEntry[]): Promise<string | undefined> {
	const refused = `${branch} may not land`;
	const diff = await git(["-c", "core.quotePath=false", "diff", "--name-only", `${base}...${tip}`]);
	if (diff.code !== 0) return `${refused}: \`git diff --name-only ${base.slice(0, 12)}...${tip.slice(0, 12)}\` failed, so the files that judge the branch cannot be found: ${diff.stderr}`;
	const changed = diff.stdout.split("\n").filter(Boolean);
	const atBase = new Map<string, string | undefined>(await Promise.all(PROOF_CONFIG.map(async path => {
		const shown = await git(["show", `${base}:${path}`]);
		return [path, shown.code === 0 ? shown.stdout : undefined] as const;
	})));
	const mixed = proofMixRefusal(refused, changed, proofFilesOf(changed, path => atBase.get(path)));
	const test = shipContract(entries)?.test_first;
	if (mixed || !test || !changed.some(path => test.includes(path))) return mixed;
	const log = await git(["-c", "core.quotePath=false", "log", "--reverse", "--no-merges", "--format=%x00%h", "--name-only", `${base}..${tip}`]);
	if (log.code !== 0) return `${refused}: git could not list the branch's commits, so a change to the test the ship contract's test_first names cannot be ruled out: ${log.stderr}`;
	const changedSince = async (sha: string, paths: string[]) => {
		const since = await git(["-c", "core.quotePath=false", "diff", "--name-only", sha, tip, "--", ...paths.map(path => `:(top)${path}`)]);
		return since.code === 0 ? since.stdout.split("\n").filter(Boolean) : undefined;
	};
	return approvedTestCheck({ test_first: test }, parseBranchLog(log.stdout), changedSince, refused, "land again");
}
