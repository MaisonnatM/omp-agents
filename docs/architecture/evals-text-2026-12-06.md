# Text ablation, 2026-12-06

This set measures what the repository's agent-facing text earns: the root instructions, the coding and design docs, the code-layout and architecture docs, the decision records, and the skills.
This file was committed before the first run, and the rule below decides what gets deleted.

## Arms

`scripts/evals/text-arms.json` holds the three arms, with neutral names so a run's folder says nothing about its arm.
Every arm starts from one squashed commit with no history, so no run can read removed text from `git log`.

| Arm | Name | Text at the base | Skills |
|---|---|---|---|
| A, full | alder | everything | the user's and the repository's |
| B, domain only | birch | `GLOSSARY.md`, `docs/usage/`, `docs/architecture.md`, `docs/architecture/`, `docs/decisions/`, and a 4-line `AGENTS.md` | none |
| C, minimal | cedar | `GLOSSARY.md`, `docs/usage/`, and a 2-line `AGENTS.md` | none |

Birch drops `CODING_STANDARDS.md`, `LEARNINGS.md`, `docs/design-rules.md`, `docs/agent-smoke.md`, `docs/code-layout.md` with its folder, and `.agents/skills/`.
Cedar also drops `docs/architecture.md`, `docs/architecture/`, and `docs/decisions/`.
`GLOSSARY.md` stays in every arm because the app and the `glossary-terms` lint rule read it.
`docs/usage/` stays in every arm because it is the user's manual, not agent text.
Links and backticked paths to a removed file become plain text, so the remaining docs still pass `src/docs.test.ts`.
Every arm keeps the user's global omp context, its extensions, and the same pinned model, `anthropic/claude-opus-5-5:auto`, with no fallback.

## Tasks

Two recent landings, each with tests that fail at the base and pass at the landed commit:

- `pilot-sleep`: a Pilot keeps its role while the dashboard puts its session to sleep, from base `d7709bac` to `3969265e`, server and shared code plus two page files.
- `term-status`: terminal tabs show a running program's status, from base `07ec0c81` to `ad59f94b`, page code only.

The prompts are the landings' commit messages with the import names the hidden tests need, worded as a plain request.

## Score

Each run gets a score out of 10:

- 6 × the share of the hidden tests that pass, 0 when the run ended on an error.
- 1 when `bun run typecheck` passes after the change.
- 1 when `bun run lint --base="$START"` passes, `START` being the arm's squashed base.
- 2 × (judge − 1) / 9, where judge is a 1 to 10 grade from one blinded judge.

The judge sees the request, the landed change as a reference, and every run's diff of that task in one pass, relabelled with random ids and stripped of branch names, hashes, and notes.
The judge runs on a model family that wrote none of the diffs.

## Prune rule

Each arm runs 3 times per task, so each arm has 6 scores.

- Alder against birch decides set X: the text alder has and birch lacks, the skills included.
- Birch against cedar decides set Y: the architecture docs, the decision records, and the domain lines of `AGENTS.md`.
- A set stays only when the larger arm's median score beats the smaller arm's median by at least 2 points.
  Otherwise the set fails.
- A failed set's files are deleted from the repository, except:
  - `docs/decisions/` stays, because the user settled one record per decision; the result is reported.
  - Text that code reads shrinks to what the code needs.
  - The user's global skills live outside this repository; the result is reported, not applied.
- Before a failed file is deleted, each rule it holds that a check can enforce becomes that check.
- A failure that shows up in 2 or more runs, of any arm, becomes a test or a lint rule, not new text.

## Power

Six runs per arm cannot detect a small effect: a 2-point gap on a 10-point score is large, and a tie means the text fails.
The pilot measured a pass-rate band near ±18 points at 54 runs per arm, so these results say whether the text clearly helps, not that it never does.
