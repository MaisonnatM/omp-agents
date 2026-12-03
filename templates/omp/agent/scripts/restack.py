#!/usr/bin/env python3
"""Move a stacked PR's own commits onto its base branch after the base was rebased, force-pushed, or squash-landed.

Usage: restack.py BASE [--old-tip REV] [--dry-run]      run inside the checkout, on the stacked PR's branch

BASE is the branch the PR stacks on. The commits go onto origin/BASE, or onto the remote's default branch once BASE
is gone from the remote, as after a squash land. A plain rebase replays the branch's old copies of the base commits
and hits add/add conflicts; this finds the old base tip the branch was built on, from the reflogs of origin/BASE and
BASE, else from base commit subjects the branch repeats, and runs `git rebase --onto <new base> <old tip>`.
--old-tip names that commit when neither finds it.

It fetches first, never pushes, and checks the PR's own diff came through unchanged.
Exits 0 when restacked or already on top, 1 on a conflict (the rebase stays under way), 2 when it cannot start, and
3 when the rebase finished but the PR's own diff changed, with the commands to compare and undo.
"""

from __future__ import annotations

import subprocess
import sys


def git(*args: str, check: bool = True) -> str:
    result = subprocess.run(["git", *args], capture_output=True, text=True)
    if check and result.returncode != 0:
        sys.stderr.write(result.stderr)
        sys.exit(2)
    return result.stdout.strip()


def fail(message: str) -> None:
    sys.stderr.write(message + "\n")
    sys.exit(2)


def is_ancestor(a: str, b: str) -> bool:
    return subprocess.run(["git", "merge-base", "--is-ancestor", a, b]).returncode == 0


def patch_id(a: str, b: str) -> str:
    diff = subprocess.run(["git", "diff", "--binary", a, b], capture_output=True).stdout
    return subprocess.run(["git", "patch-id", "--stable"], input=diff, capture_output=True).stdout.decode().split(" ")[0]


def old_tip(base: str, onto: str) -> str | None:
    """The newest commit of HEAD's history that a former tip of the base reached and the new base does not hold."""
    tips: list[str] = []
    for ref in (f"refs/remotes/origin/{base}", f"refs/heads/{base}"):
        tips += git("reflog", "show", "--format=%H", ref, "--", check=False).splitlines()
    candidates = {git("merge-base", "HEAD", tip, check=False) for tip in tips}
    candidates = [c for c in candidates if c and not is_ancestor(c, onto)]
    if candidates:
        return min(candidates, key=lambda c: int(git("rev-list", "--count", f"{c}..HEAD")))
    # No reflog reached it, as in a fresh clone: the branch's oldest commits repeat the base's subjects.
    default = default_branch()
    if onto == f"origin/{default}":
        return None
    subjects = set(git("log", "--format=%s", onto, "--not", f"origin/{default}").splitlines())
    last = None
    for sha, subject in (line.split(" ", 1) for line in git("log", "--reverse", "--format=%H %s", f"{onto}..HEAD").splitlines()):
        if subject not in subjects:
            break
        last = sha
    return last


def default_branch() -> str:
    head = git("symbolic-ref", "--short", "refs/remotes/origin/HEAD", check=False)
    return head.removeprefix("origin/") or "main"


def main(argv: list[str]) -> None:
    args = [a for a in argv if a != "--dry-run"]
    dry = len(args) != len(argv)
    tip = None
    if "--old-tip" in args:
        i = args.index("--old-tip")
        if i + 1 >= len(args):
            fail("--old-tip needs a commit")
        tip = git("rev-parse", "--verify", f"{args[i + 1]}^{{commit}}")
        del args[i : i + 2]
    if len(args) != 1 or args[0].startswith("-"):
        fail(__doc__.strip().splitlines()[2])
    base = args[0]
    branch = git("branch", "--show-current")
    if not branch:
        fail("HEAD is detached: switch to the stacked PR's branch first.")
    if git("status", "--porcelain", "--untracked-files=no"):
        fail("The checkout has uncommitted changes: commit or stash them first.")
    git("fetch", "--quiet", "origin")
    gone = subprocess.run(["git", "ls-remote", "--exit-code", "--heads", "origin", base], capture_output=True).returncode == 2
    onto = f"origin/{default_branch()}" if gone else f"origin/{base}"
    if is_ancestor(onto, "HEAD"):
        print(f"{branch} already sits on {onto}; nothing to restack.")
        return
    tip = tip or old_tip(base, onto) or git("merge-base", "HEAD", onto)
    if git("rev-list", "--merges", f"{tip}..HEAD"):
        fail(
            f"{branch} merged its base after {tip[:10]}: reset it to that merge's first parent, run "
            f"`git rebase --onto {onto} <old base tip>`, then rebase on origin/{default_branch()}."
        )
    own = git("rev-list", "--count", f"{tip}..HEAD")
    print(f"{branch}: {own} own commit(s) after {tip[:10]} {git('log', '-1', '--format=%s', tip)!r} go onto {onto}" + (" (base gone from origin)" if gone else ""))
    if dry:
        print(f"git -c rerere.enabled=false rebase --onto {onto} {tip[:10]}")
        return
    before = git("rev-parse", "HEAD")
    expected = patch_id(tip, before)
    if subprocess.run(["git", "-c", "rerere.enabled=false", "rebase", "--quiet", "--onto", onto, tip]).returncode != 0:
        conflicts = git("diff", "--name-only", "--diff-filter=U", check=False)
        sys.stderr.write(f"Conflict in: {conflicts or 'see git status'}. Resolve, `git add`, `git rebase --continue`; or `git rebase --abort`.\n")
        sys.exit(1)
    if patch_id(onto, "HEAD") != expected:
        sys.stderr.write(
            f"Restacked, but the PR's own diff changed. Compare: git range-diff {tip[:10]}..{before[:10]} {onto}..HEAD; "
            f"undo: git reset --hard {before[:10]}\n"
        )
        sys.exit(3)
    print(f"Restacked {branch} onto {onto}; its own diff is unchanged. Push with `git push --force-with-lease`.")


if __name__ == "__main__":
    main(sys.argv[1:])
