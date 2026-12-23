---
status: superseded
superseded-by: 2026-12-23-keep-a-repositorys-words-and-rules-in-its-project-memory
date: 2026-11-27
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/AGENTS.md
  - templates/omp/agent/scripts/user-prompts.py
---

# Keep the user's words in AGENTS.md

In the context of agents misreading the user's own words, such as "plan" or "project", which `GLOSSARY.md` cannot cover because it holds one repository's vocabulary, we chose a `## My words` section in `~/.omp/agent/AGENTS.md` that agents fill in on their own whenever the user corrects a word, over a store with its own tool and dashboard page and over `_You say_:` lines in each repository's glossary.
Every session in every repository gets the words in its cached head with no tool call, and Settings sync already carries the file, accepting a file the installer then treats as edited and a list agents grow without review.
`templates/omp/agent/scripts/user-prompts.py` prints the prompts the user typed over the last hours, each after the end of the agent reply it answered, so a daily routine can add the words he used that day.
Words that hold in one Workspace go under a `### <repository folder name>` heading in the same section, over an `AGENTS.local.md` in each repository: the worktree guard asks the user before every edit to an ignored file in a main checkout, and Settings sync would not carry it.

## Options considered

- **A store with a tool and a page, like project memory.** Editable on its own page, but a tool, a store, and a page for about thirty lines.
- **`_You say_:` lines in each repository's `GLOSSARY.md`.** Reach only sessions in that repository, and only once they read the glossary.

## Revisit when

The section grows past what a session's head should carry, or agents add lines the user removes.
