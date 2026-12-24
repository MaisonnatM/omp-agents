---
name: decision-records
description: Keep a project's decision records, one file per architecturally significant choice the user settles, in `docs/decisions/`. Use when the user settles a choice that is hard to reverse or shapes the code's structure, data, or interfaces, or before you change code or behavior a record may cover; never for routine implementation choices the agent makes.
---

# Decision records

A decision record is one Markdown file that keeps one architecturally significant choice made in a project, with what was chosen, over which options, and why.
Records live in the repository beside the code they govern, so whoever changes that code next learns why it is the way it is.
Records are the one place for a project's product and architecture decisions; never keep a decision in project memory, a rules file, or a comment instead.

## Find the records

Records live in `docs/decisions/` at the repository root.
If the repository already keeps them elsewhere, such as `decisions/`, `docs/adr/` or `doc/adr/`, use that directory instead, and read the commands below with it.

- List every title with `grep -m1 -H '^# ' docs/decisions/*.md`.
- List the choices each person settled with `grep -H '^decision-makers:' docs/decisions/*.md`.
- Find the records that cover a file by matching it against each record's `governs` globs, or by grepping the directory for its file names, symbols, and domain words.

## Read before you change

Before you change code or behavior, read every `accepted` record that covers it.
If your change goes against an `accepted` record, tell the user, then supersede the record in the same change, as [Change a decision](#change-a-decision) says.
A `rejected` record names an option someone already turned down.
Propose that option again only when the context the record describes has changed, and say what changed.

## Record a settled architectural choice

Record a choice only when all of these are true:

- The user settled it, such as an answer to a question you asked or an option they turned down.
- It is architecturally significant: it is hard to reverse, or it shapes the code's structure, its data, or an interface other code or people depend on, such as a storage engine, a module boundary, a schema, an API contract, or a dependency.
- There were two or more options that would each work, and someone who knows the code could reasonably have picked another one.

Never record a routine implementation choice you make while building, such as a helper's name, a loop's shape, a test layout, or which of two equivalent library calls to use; the code and the commit message carry those.
When you make a choice alone that you think is architecturally significant, ask the user to settle it before you record it.
Skip a choice that a record, a repository convention, a linter, or the user's exact instruction already fixes.
Write one record per choice; a choice made in phases, such as a stopgap now and a redesign later, gets one record per phase.
Commit the record with the change it governs, so a revert removes both.

## Name the file

Name the file `YYYY-MM-DD-slug.md`, the day you made the choice followed by the title in lowercase words joined by hyphens, such as `2026-10-27-store-sessions-in-sqlite.md`.
Never number records.
Parallel branches each read the same highest number and take the same next one, and git merges the duplicates without a conflict; with a date and a slug, two branches can collide only by adding the same file name, which git refuses to merge.
Cite a record by its file name, without `.md`.
In a directory of numbered records, name new records by date and leave the old numbers as they are.

## Write the record

Every record starts with this short form:

```markdown
---
status: accepted
date: 2026-10-27
decision-makers: Ada
governs:
  - src/sessions/store.ts
  - src/sessions/migrations/**
---

# Store sessions in SQLite

In the context of the session list, facing reads that scan every session file on each start, we chose SQLite over one JSON file and over the existing per-session files, to load the list in one query, accepting a native dependency and a schema to migrate.
```

The frontmatter holds these fields:

- `status`: one of `proposed`, `accepted`, `rejected`, `deprecated`, or `superseded`.
  `proposed` waits on someone in `decision-makers`; `accepted` is in force; `rejected` keeps a turned-down option from coming back; `deprecated` no longer applies and has no replacement; `superseded` names its replacement in `superseded-by`.
- `date`: the day the choice was made, the same date the file name starts with.
- `decision-makers`: who chose.
  Write the name of the user who settled the choice.
- `supersedes`: the file names of the records this one replaces, when it replaces any.
- `superseded-by`: the file name of the record that replaced this one, set only when `status` is `superseded`.
- `governs`: the files the decision covers, as a list of paths or globs from the repository root, such as `web/components/inbox/**`.
  Every `proposed` or `accepted` record needs it.
  List the narrowest set that is true; each entry must match at least one file.
- `coexists`: the file names of `accepted` records that deliberately govern some of the same files as this one, when any do.

Two `accepted` records overlap when one file matches a `governs` entry of each.
A new `accepted` record may overlap another only when its `supersedes` or `coexists` names that record, or that record's `coexists` names it; otherwise narrow `governs` or supersede the other record.

The title states the choice, not the topic: "Store sessions in SQLite", not "Session storage".
The paragraph under the title is a Y-statement with six parts: the context, the concern it faces, the option chosen, the options rejected, the benefit, and the cost accepted.
Split it into two or three sentences when it runs long, but keep all six parts.

Add these sections after the paragraph when the choice is hard to reverse, changes what users see, or the user debated it:

- `## Context`: the facts and the forces in tension, written so they favor no option.
- `## Options considered`: each option with what it offers and why it lost.
  Name at least two real options, and never invent one to fill the section.
- `## Consequences`: what gets better, what gets worse, and who notices, such as users, maintainers, or operators.
- `## Confirmation`: the test, lint, or review that shows the code follows the choice.
  Every new `accepted` record needs this section.
  Name each test file by its path from the repository root in backticks, such as `src/sessions/store.test.ts`; landing runs those tests whenever a change touches the files the record governs.
- `## Revisit when`: how confident the choice is, and the change in context that should reopen it.

Write to a developer who joins the project a year from now, in full sentences.
Derive the criteria from the problem, not from the features of the option you prefer.
Name the costs; every choice has one.
Keep the record to one screen, and link a design doc instead of copying it.

## Change a decision

Once a record is `accepted`, change only its `status` and `superseded-by` fields, a broken link, or a typo.
The history of what was decided, and for how long, is the point of the record.

To change a decision:

1. Write a new record whose `supersedes` names the old one and whose context says what changed.
2. In the old record, set `status: superseded` and `superseded-by` to the new record's file name.
3. Commit both records with the code change.

When the code a record covers is deleted with no replacement, set the record's `status` to `deprecated`.
When a record's `governs` entry matches no file anymore, point it at the files that replaced that code, or deprecate the record.

## Check the records

After you add or change a record, run `bun check.ts <directory>`, with `check.ts` from this skill's directory and the records directory, which defaults to the first of `docs/decisions`, `decisions`, `docs/adr` and `doc/adr` that exists.
It lists each file name, frontmatter field, `supersedes` and `coexists` link, and `governs` entry that breaks these rules, and each repository path, or "`Name` in `path`", that a `proposed` or `accepted` record cites and the code no longer holds; it exits with code 1 when it finds any.
When a current record names something gone, fix only that name if the record or its change says what replaced it; otherwise supersede or deprecate the record.

In a repository that lands through `scripts/check-decision-records.ts`, `check.ts` is not enough: once you commit the record, also run `bun scripts/check-decision-records.ts --no-tests` before you land. Landing checks each new `accepted` record for a `## Confirmation` section and for overlaps, lists the `accepted` records whose governed files the change touches, and runs their Confirmation tests.
