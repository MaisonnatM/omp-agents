---
status: accepted
date: 2026-12-23
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/AGENTS.md
  - templates/omp/agent/scripts/user-prompts.py
coexists:
  - 2026-11-26-context-files-keep-only-undiscoverable-global-lines
supersedes:
  - 2026-11-27-keep-the-users-words-in-agents-md
---

# Keep a repository's words and rules in its project memory

In the context of the global files under `~/.omp/agent/`, which every session loads, facing the words, rules, and examples of one repository that had piled up there and that sessions in every other repository read, we chose that repository's project memory for what concerns it alone, over headings per repository in the global `AGENTS.md` and over each repository's committed `AGENTS.md`.
A session now reads only what applies where it works, and a word can be saved without a file edit the worktree guard asks about.
We accept that a session sees only each memory's line of at most 120 characters until it reads the body, and that a rule a few repositories share is written once in each.

## Context

The 2026-11-27 record put the user's words in `## My words`, with a heading per repository for those that hold in one.
A month later four repositories had such a heading, and skills, workflow docs, and extension messages named single repositories too.
Maxence asked that rules be written where they apply.

## Options considered

- **Headings per repository in the global `AGENTS.md`.** In every session's prompt whole, but mostly about repositories the session is not in.
- **Each repository's `AGENTS.md`.** Loads only there, but it is committed, so teammates would get one person's words and preferences.
- **Project memory.** Loads only there, stays personal, and reaches every worktree of the repository, at the cost of a short line.

## Consequences

- Words that hold everywhere stay in `## My words`, and agents still add and fix them without asking.
- A word of one repository is a fact whose slug starts with `word-`; the Learn my words routine writes it there.
- A personal script or skill for one repository goes in its git-ignored `.omp/`.
- `templates/omp/agent/scripts/worktree-deps.py` keeps its one repository-specific setup step, since no prompt loads the script.

## Confirmation

`templates/omp/project-names.test.ts` fails when a prompt, skill, doc, or extension of the starter kit names one of the maintainer's other projects, and `src/server/built-in-routines.test.ts` checks where the Learn my words routine writes.

## Revisit when

Agents misread words because the short line was not enough, or a rule shared by several repositories drifts between their copies.
