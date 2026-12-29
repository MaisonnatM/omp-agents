---
name: omp-release
description: Check a new omp release against omp-agents before the tested version moves to it. Use when omp ships a release, a routine runs the omp release check, or someone asks whether this repository works with an omp version.
---

# omp release check

omp-agents imports omp's own modules from the installed package (see [omp modules](../../../docs/architecture/omp-modules.md)), so each omp release can break it, change behavior it relies on, or add something the dashboard should handle.
This check finds which, with evidence, and moves the version pins only when nothing else needs to change.

An unattended run (a routine started the session, or the prompt says unattended) makes every call itself and ends with the report; it never asks a question.

## 1. Run the script

Run `OMP_HEAVY_SUITE=1 python3 ~/.omp/agent/scripts/heavy.py bun run omp-release` from the repository root, with `<version>` at its end for a release other than npm's latest; it runs the full test suite, so it waits for any other full suite, such as a landing's, to end.
When it prints `omp <version> is the newest release; nothing to check`, report that line and stop.
Otherwise it prints the report's path and a three-line summary; a failing test is a finding, not a reason to stop.

## 2. Read the report

The report has five sections: Tests, Module check, omp files, Changelogs, and Source diffs.
Read Tests, Module check, and omp files in full, then the Changelogs and Source diffs section by section, by line range.
The tested version is the one `.github/workflows/checks.yml` installs; the release checked is the target.
The script deletes its installs, so an omp line comes from a diff's `+` side, whose line numbers are the target's.
For a file without a diff, run `bun add --linker hoisted @oh-my-pi/pi-coding-agent@<target>` in an empty temporary directory and read it under `node_modules/@oh-my-pi/`.

Then compare Claude Code: omp sends `DEFAULT_CLAUDE_CODE_VERSION` from `@oh-my-pi/pi-ai`'s `src` (grep `CLAUDE_CODE_VERSION` in the target install) to Anthropic.
When it is newer than `claude --version`, put "update Claude Code to at least <version>" under MUST change; otherwise list it under No impact with both versions.
This update never blocks the version bump: step 5 makes it.

## 3. Check the patch

`patches/*.patch` is written against a checkout of upstream omp, not the npm package.
For each patch, clone the target's tag and check it there:

```sh
git clone --depth 1 --branch v<target> https://github.com/can1357/oh-my-pi <tmp>/omp
git -C <tmp>/omp apply --check <repo>/patches/<patch>
git -C <tmp>/omp apply --check --exclude='packages/*/CHANGELOG.md' <repo>/patches/<patch>
```

The second check leaves out the changelog hunks, which fail on most releases, so the files it names are the source that needs porting.
Remove the clone afterwards.

## 4. Sort every finding

Go through every changelog section and every changed file in the report.
For each, find what in this repository it touches: the `scripts/omp-files.ts` entry that lists the file and what the app uses from it, the [omp modules](../../../docs/architecture/omp-modules.md) rule it may break, the `src/omp/` file that loads it, and the callers of the export, found with grep.
Each finding goes in one bucket:

- **MUST change**: a failing test or module check, an export or behavior this repository relies on that the release changed (RPC frames and commands, the session file format, settings keys, paths), a patch whose source hunks no longer apply, and the version pins, which every newer release needs.
  `src/pins.test.ts` lists the pins and fails when they disagree.
- **SHOULD adopt**: a new capability the dashboard should handle as an RPC host or a session viewer, such as a new RPC command, frame, or field, a new session entry type, or a new extension UI request.
- **Docs drift**: a statement under `docs/architecture/` or `docs/usage/` that the release makes false, such as a moved file, a renamed export, or changed behavior that a doc describes.

Every finding carries four pieces of evidence: the changelog version, the quoted changelog entry (or `no changelog entry` for one found only in a diff), the repository `file:line` it affects, and the omp `file:line` that shows it.
A changed file with no finding goes on a No impact line with a one-sentence reason.
The step is done when every changed file in the report sits in a bucket or on the No impact list, and every changelog section has been read.

## 5. Report, and bump the pins when that is all

Write the report as Markdown: the versions, the test and module check results, the patch result, the three buckets, and the No impact list.

When MUST change holds only the version pins, and at most a Claude Code update, and both the tests and the module check passed, open the version bump:

1. When MUST change names a Claude Code update, run `claude update`, then check that `claude --version` reaches the version omp needs; if it does not, stop and report that.
2. Create a worktree off `origin/main` on a branch named `omp-<target>`, outside this checkout, and run `bun install --frozen-lockfile` there.
3. In it, change the tested version to the target at every pin site listed under MUST change.
4. Run `bun install -g --ignore-scripts @oh-my-pi/pi-coding-agent@<target>`, so the land checks import the target, then run `bun test` and `bun run typecheck` in the worktree with `OMP_PACKAGE_DIR` unset.
5. Add a `CHANGELOG.md` line under today's heading, as [Changelog](../../../CODING_STANDARDS.md#changelog) says, such as "Behind the scenes: tested with omp <target>.", and commit with the message `Test with omp <target>`.
6. Land it with the `land` tool, passing the worktree as `path`, and deliver your report in the reply, naming the Claude Code update when you made one.

In every other case, deliver the report and leave the repository as it is.
