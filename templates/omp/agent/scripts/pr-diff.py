#!/usr/bin/env python3
"""Split a pull request's or a git range's diff into one file per changed file and print only an index of them.

Usage: pr-diff.py OWNER/REPO NUMBER [--skip GLOB ...]
       pr-diff.py RANGE [--skip GLOB ...]      e.g. origin/main...HEAD, run inside the checkout

Writes each file's diff to ${TMPDIR:-/tmp}/pr-diff/<name>-<head7>/<NN>-<path with / as __>.diff, <name> being
<owner-repo>-<number> or git-<range>, so a session reads one file's diff at a time instead of printing the whole diff.
A file whose path matches a --skip glob, such as '*.test.ts', gets no diff file and is listed on one line.
Exits with gh's or git's status when it fails.
"""

from __future__ import annotations

import fnmatch
import os
import re
import subprocess
import sys


def run(*args: str) -> str:
    result = subprocess.run(list(args), capture_output=True, text=True)
    if result.returncode != 0:
        sys.stderr.write(result.stderr)
        sys.exit(result.returncode or 1)
    return result.stdout


def file_path(header: str, body: list[str]) -> str:
    for line in body:
        if line.startswith("+++ b/"):
            return line[6:]
        if line.startswith("rename to "):
            return line[10:]
    for line in body:
        if line.startswith("--- a/"):
            return line[6:]
    match = re.match(r"diff --git a/(.*) b/(.*)$", header)
    return match.group(2) if match else header


def main(argv: list[str]) -> None:
    skips: list[str] = []
    positional: list[str] = []
    i = 0
    while i < len(argv):
        if argv[i] == "--skip" and i + 1 < len(argv):
            skips.append(argv[i + 1])
            i += 2
        else:
            positional.append(argv[i])
            i += 1
    if len(positional) == 2:
        repo, number = positional
        head = run("gh", "pr", "view", number, "--repo", repo, "--json", "headRefOid", "--jq", ".headRefOid").strip()
        diff = run("gh", "pr", "diff", number, "--repo", repo)
        name = f"{repo.replace('/', '-')}-{number}"
    elif len(positional) == 1:
        diff_range = positional[0]
        head = run("git", "rev-parse", "HEAD").strip()
        diff = run("git", "diff", "--no-color", "--no-ext-diff", diff_range)
        name = "git-" + re.sub(r"[^A-Za-z0-9_.-]+", "_", diff_range)
    else:
        sys.exit(__doc__)

    chunks: list[list[str]] = []
    for line in diff.splitlines():
        if line.startswith("diff --git "):
            chunks.append([line])
        elif chunks:
            chunks[-1].append(line)

    out_dir = os.path.join(os.environ.get("TMPDIR", "/tmp"), "pr-diff", f"{name}-{head[:7]}")
    os.makedirs(out_dir, exist_ok=True)

    rows: list[str] = []
    skipped: list[str] = []
    total_add = total_del = 0
    for n, chunk in enumerate(chunks, 1):
        path = file_path(chunk[0], chunk[1:])
        adds = sum(1 for l in chunk if l.startswith("+") and not l.startswith("+++ "))
        dels = sum(1 for l in chunk if l.startswith("-") and not l.startswith("--- "))
        total_add += adds
        total_del += dels
        if any(fnmatch.fnmatch(path, glob) for glob in skips):
            skipped.append(path)
            continue
        target = os.path.join(out_dir, f"{n:02d}-{path.replace('/', '__')}.diff")
        with open(target, "w") as handle:
            handle.write("\n".join(chunk) + "\n")
        binary = "  (binary)" if any(l.startswith("Binary files ") for l in chunk) else ""
        rows.append(f"{n:02d}  +{adds} -{dels}  {len(chunk)} lines  {path}{binary}  → {target}")

    print(f"head {head}")
    print(f"{len(chunks)} files, +{total_add} -{total_del}")
    for row in rows:
        print(row)
    if skipped:
        print(f"skipped ({len(skipped)}): {', '.join(skipped)}")


if __name__ == "__main__":
    main(sys.argv[1:])
