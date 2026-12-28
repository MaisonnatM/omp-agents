#!/usr/bin/env python3
"""Prepare a new git worktree's dependencies from its main checkout, cheaply on APFS.

Usage: worktree-deps.py add REPO BRANCH PATH BASE    (create the worktree, then prepare it)
       worktree-deps.py [WORKTREE]                   (default: the worktree holding the current directory)

`add` runs `git worktree add -b BRANCH PATH BASE` in REPO with its hooks skipped, so a post-checkout hook, such as
yampa's, does not run a full install before this script prepares the worktree.

- Each JavaScript project the main checkout has installed (a tracked lockfile with node_modules beside it): clone the
  main checkout's node_modules copy-on-write and run the package manager's install, which changes only the packages
  the worktree's lockfile pins differently; when the clone fails, run a plain frozen install. One clonefile(2) call
  clones the whole tree, about ten times faster than `cp -c -R`, which clones file by file; a clone adds no disk until
  a file changes. The lockfiles need not match: the main checkout's node_modules often lags its own lockfile anyway.
- A uv project the main checkout has installed: `uv sync --frozen`. Its .venv is never cloned: the scripts' shebangs
  and the editable install name the main checkout, and uv already clones packages from its cache.
- In yampa, the other steps of its `task worktree:setup`: env file symlinks and React Router types.

Exits with the status of the first command that fails.
"""

from __future__ import annotations

import ctypes
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

LOCKFILES = ("package-lock.json", "bun.lock", "bun.lockb", "pnpm-lock.yaml", "yarn.lock")
FROZEN_INSTALL = {
    "package-lock.json": ["npm", "ci", "--prefer-offline", "--no-audit", "--no-fund"],
    "bun.lock": ["bun", "install", "--frozen-lockfile"],
    "bun.lockb": ["bun", "install", "--frozen-lockfile"],
    "pnpm-lock.yaml": ["pnpm", "install", "--frozen-lockfile", "--prefer-offline"],
    "yarn.lock": ["yarn", "install", "--frozen-lockfile"],
}
# Yampa's env files its `task worktree:setup` links from the main checkout.
YAMPA_ENV_FILES = ("local.env", "shared-secrets.env")

_libc = ctypes.CDLL(None, use_errno=True)


def log(message: str) -> None:
    print(f"worktree-deps: {message}", flush=True)


def run(cmd: list[str], cwd: Path, check: bool = True) -> int:
    code = subprocess.run(cmd, cwd=cwd).returncode
    if check and code != 0:
        log(f"`{' '.join(cmd)}` in {cwd} exited with {code}")
        sys.exit(code)
    return code


def git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def clone(src: Path, dst: Path) -> bool:
    """Clone SRC, a file or a whole tree, to DST copy-on-write; True when DST holds it or SRC is missing."""
    if not src.exists() or dst.exists() or dst.is_symlink():
        return True
    if _libc.clonefile(os.fsencode(src), os.fsencode(dst), ctypes.c_uint32(0)) == 0:
        return True
    log(f"cloning {src} failed: {os.strerror(ctypes.get_errno())}")
    if dst.is_dir():
        shutil.rmtree(dst)
    return False


def node_install(project: Path, lockfile: str, reconcile: bool) -> None:
    if reconcile:
        if lockfile != "package-lock.json":
            run(FROZEN_INSTALL[lockfile], project)
            return
        # `npm ci` deletes node_modules first, so reconcile with `npm install`, which leaves a matching lockfile as is.
        npm_install = ["npm", "install", "--prefer-offline", "--no-audit", "--no-fund"]
        if run(npm_install, project, check=False) == 0 and run(["git", "diff", "--quiet", "--", lockfile], project, check=False) == 0:
            return
        log(f"reconciling {project}/node_modules failed or rewrote {lockfile}; restoring it and running npm ci")
        run(["git", "checkout", "--", lockfile], project)
    run(FROZEN_INSTALL[lockfile], project)


def add(repo: str, branch: str, path: str, base: str) -> None:
    main_checkout = Path(repo).expanduser()
    run(["git", "-c", "core.hooksPath=/dev/null", "worktree", "add", "-b", branch, path, base], main_checkout)
    # The rules, so rule:// names resolve, and the design guide with its example images.
    for folder in (".omp/rules", ".omp/design"):
        link_untracked(main_checkout, Path(path).expanduser(), folder)


def link_untracked(main_checkout: Path, worktree: Path, folder: str) -> None:
    """Symlink FOLDER of the main checkout, when git tracks none of it, into the worktree, so its files open there too."""
    source = main_checkout / folder
    target = worktree / folder
    if not source.is_dir() or target.exists() or target.is_symlink():
        return
    if git(main_checkout, "ls-files", folder):
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    target.symlink_to(source.resolve())
    if git(worktree, "status", "--porcelain", "--", folder):
        exclude = Path(git(worktree, "rev-parse", "--git-path", "info/exclude"))
        if not exclude.is_absolute():
            exclude = worktree / exclude
        exclude.parent.mkdir(parents=True, exist_ok=True)
        with exclude.open("a") as f:
            f.write(f"/{folder}\n")
    log(f"linked {source} into {worktree}")


def main() -> None:
    target = sys.argv[1] if len(sys.argv) > 1 else "."
    if target == "add":
        if len(sys.argv) != 6:
            log("usage: worktree-deps.py add REPO BRANCH PATH BASE")
            sys.exit(2)
        add(*sys.argv[2:6])
        target = str(Path(sys.argv[2]).expanduser() / Path(sys.argv[4]).expanduser())
    wt = Path(git(Path(target), "rev-parse", "--show-toplevel"))
    checkout = Path(git(wt, "rev-parse", "--path-format=absolute", "--git-common-dir")).parent
    if wt == checkout:
        log(f"{wt} is the main checkout, not a linked worktree")
        sys.exit(1)

    for path in git(wt, "ls-files", "-z", "--", *(f"*{name}" for name in LOCKFILES)).split("\0"):
        rel = Path(path)
        if rel.name not in LOCKFILES:
            continue
        source, project = checkout / rel.parent, wt / rel.parent
        if not (source / "node_modules").is_dir() or (source / "node_modules").is_symlink():
            continue
        start = time.monotonic()
        # A node_modules already there, as on a rerun, is reconciled the same way instead of deleted by a frozen install.
        reconcile = (project / "node_modules").exists() or clone(source / "node_modules", project / "node_modules")
        node_install(project, rel.name, reconcile)
        log(f"{rel.parent}: {'reconciled' if reconcile else 'installed from scratch'} in {time.monotonic() - start:.1f}s")

    if (wt / "uv.lock").is_file() and (checkout / ".venv").is_dir():
        start = time.monotonic()
        run(["uv", "sync", "--frozen"], wt)
        log(f"uv sync in {time.monotonic() - start:.1f}s")

    # Yampa: the steps of its `task worktree:setup` (Taskfile.yml) besides the installs above.
    taskfile = wt / "Taskfile.yml"
    if taskfile.is_file() and "\n  worktree:setup:\n" in taskfile.read_text():
        for name in YAMPA_ENV_FILES:
            link, target = wt / "envs" / name, checkout / "envs" / name
            if target.exists() and not link.exists() and not link.is_symlink():
                link.symlink_to(target)
        run(["npm", "run", "generate:router-types"], wt / "front")


if __name__ == "__main__":
    main()
