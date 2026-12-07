---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - docs/decisions/**
  - src/docs.test.ts
supersedes: 2026-10-27-keep-one-dated-file-per-decision
---

# Record only architectural choices the user settles

In the context of `docs/decisions/`, facing a rule that asked for every choice with a viable alternative while the `decision-records` skill records only what the user settled, we chose to keep one immutable dated file per decision but record only architecturally significant choices the user settled, over recording every viable choice an agent makes, so a record marks a choice someone must not undo by accident.
We accept that routine and agent-only choices, such as an interface detail or a helper's shape, live only in the code and its commit message.

## Context

The superseded record asked for every choice with a viable alternative, not only architecture, and agents wrote most records: by this date 101 of the 315 records named only `agent` as their decision-maker.
The `decision-records` skill every session loads says the opposite: record a choice only when the user settled it, it is hard to reverse or shapes the code's structure, data, or interfaces, and another option would also have worked.
Two rules for the same directory left each agent to pick one, and the many routine records buried the ones that govern the code.

## Options considered

- Keep recording every viable choice: the history is complete, but routine records outnumber the binding ones, and the rule contradicts the skill agents follow.
- Record only architecturally significant choices the user settled, as the skill says: chosen, since each record then governs code someone may later want to change.

## Consequences

- Records stay one immutable file per decision named `YYYY-MM-DD-slug.md`, never numbered, and change only by a new record that supersedes the old one, as before.
- An agent that makes a choice it thinks is significant asks the user to settle it before writing a record.
- Records already written by an agent alone stay as history; they are superseded or deprecated only when their subject changes.

## Confirmation

`bun test src/docs.test.ts` runs the skill's `check.ts` on this directory; review of a change checks that a new record names the user in `decision-makers`.

## Revisit when

The user wants agent-only choices kept again, or omp gains its own store of decisions that agents read without a skill.
