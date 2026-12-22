import { execFileSync } from "node:child_process";
import { positionals, within } from "../shell/commands";
import { CONFIG_FILE, type LandConfig, readConfig } from "./lander";

function gitOut(dir: string, args: string[]): string | null {
	try {
		return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
	} catch {
		return null;
	}
}

/** The land config of the repository `dir` is in, `null` when it has none or cannot be read. */
export function configAt(dir: string): LandConfig | null {
	const top = gitOut(dir, ["rev-parse", "--show-toplevel"]);
	if (top === null) return null;
	try {
		return readConfig(top);
	} catch {
		// A broken config refuses in `land` itself, with the reason; the gate leaves commands alone until it parses.
		return null;
	}
}

/** A refspec's two sides, a local branch without its `refs/heads/`; `dst` is `undefined` when it has no `:`. */
export function parseRefspec(refspec: string): { src: string; dst: string | undefined; forced: boolean } {
	const [src, dst] = refspec.replace(/^\+/, "").split(":").map(ref => ref.replace(/^refs\/heads\//, ""));
	return { src: src ?? "", dst, forced: refspec.startsWith("+") };
}

const BLOCKED = (what: string, config: LandConfig) =>
	`Blocked: this repository lands on ${config.remote}/${config.target} only through the \`land\` tool (${CONFIG_FILE}), which merges into a fresh copy of ${config.remote}/${config.target}, runs its checks on the merged result, and pushes. ${what} would skip that. Commit on your branch and call \`land\` with a divergence note instead.`;

/** Whether a `git pull`, `reset`, or `rebase` of the target, given its positional words, brings in commits neither the target nor its remote copy has. */
function takesOtherWork(sub: string, names: string[], at: string, config: LandConfig): boolean {
	if (sub === "pull") {
		const [remote, ...refspecs] = names;
		return refspecs.length > 0 && (remote !== config.remote || refspecs.some(r => parseRefspec(r).src !== config.target));
	}
	// More words after a reset's commit are paths, and a path alone is no commit.
	const commit = names.length === 1 || sub === "rebase" ? gitOut(at, ["rev-parse", "-q", "--verify", `${names[0]}^{commit}`]) : null;
	return commit !== null && [`refs/heads/${config.target}`, `refs/remotes/${config.remote}/${config.target}`].every(ref => gitOut(at, ["merge-base", "--is-ancestor", commit, ref]) === null);
}

/** Why the git or gh command `words`, run in `dir`, may not run, or `undefined` when it does not reach the target branch. */
export function bypass(words: string[], dir: string | null): string | undefined {
	const [tool, ...rest] = words;
	if (tool !== "git" && tool !== "gh") return undefined;
	let at = dir;
	let i = 0;
	for (; tool === "git" && i < rest.length && rest[i].startsWith("-"); i++) {
		if (rest[i] === "-C") at = within(at, rest[++i]);
		else if (rest[i] === "-c") i++;
	}
	const sub = rest[i];
	const args = rest.slice(i + 1);
	const pushes = tool === "git" && sub === "push";
	const merges = tool === "git" && sub === "merge";
	// On the target, each of these can bring another branch's commits in as a merge does.
	const absorbs = tool === "git" && (sub === "pull" || sub === "reset" || sub === "rebase");
	const prMerge = tool === "gh" && sub === "pr" && args[0] === "merge";
	if (!pushes && !merges && !absorbs && !prMerge) return undefined;
	if (at === null) {
		return pushes || prMerge
			? `Blocked: \`${words.join(" ")}\` runs in a directory this gate cannot locate, because a variable, a command substitution, or \`cd -\` names it, so it cannot tell whether the repository lands through \`land\`. Write the directory out, then retry.`
			: undefined;
	}
	const config = configAt(at);
	if (!config) return undefined;
	if (prMerge) return BLOCKED("Merging the pull request on GitHub", config);
	const current = gitOut(at, ["symbolic-ref", "--short", "-q", "HEAD"]);
	if (merges) {
		if (current !== config.target || args.some(a => a === "--abort" || a === "--quit" || a === "--continue")) return undefined;
		if (args.includes("--ff-only") && positionals(args).every(p => p === `${config.remote}/${config.target}`)) return undefined;
		return BLOCKED(`Merging into ${config.target}`, config);
	}
	if (absorbs) {
		const names = positionals(args);
		// `git rebase <upstream> <branch>` checks the branch out first.
		const branch = sub === "rebase" && names.length === 2 ? names[1] : current;
		return branch === config.target && takesOtherWork(sub, names, at, config) ? BLOCKED(`Bringing another branch into ${config.target} with \`git ${sub}\``, config) : undefined;
	}
	if (args.some(a => a === "--all" || a === "--mirror" || a === "--branches")) return BLOCKED("Pushing every branch", config);
	const [remote, ...refspecs] = positionals(args);
	if (remote !== undefined && remote !== config.remote) return undefined;
	const reaches = refspecs.length === 0 ? current === config.target : refspecs.map(parseRefspec).some(({ src, dst = src }) => dst === config.target || (dst === "HEAD" && current === config.target));
	return reaches ? BLOCKED(`Pushing to ${config.target}`, config) : undefined;
}
