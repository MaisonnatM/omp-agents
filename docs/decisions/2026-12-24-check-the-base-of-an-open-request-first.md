---
status: accepted
date: 2026-12-24
decision-makers: Maxence
governs:
  - templates/omp/agent/APPEND_SYSTEM.md
  - templates/omp/agent/skills/framing/SKILL.md
  - templates/omp/agent/agents/objector.md
coexists:
  - 2026-11-02-agents-start-ship-themselves-and-ship-without-a-ticket
  - 2026-11-11-agents-make-artifacts-on-their-own
  - 2026-11-26-context-files-keep-only-undiscoverable-global-lines
  - 2026-12-01-chain-dependent-calls-in-eval-through-a-prompt-rule-not-code-mode
  - 2026-12-07-ship-starts-itself-plans-through-a-grill-and-an-arena-and-runs-both-reviews-at-once
  - 2026-12-07-subagents-drop-the-main-sessions-tools-when-they-start
  - 2026-12-24-questions-leave-the-choice-to-the-user
---

# Check the base of an open request first

In the context of open requests, facing agents that polished what exists even when its base was wrong, such as a crawling zombie rebuilt on its old skeleton, we chose a skill that checks the base first and an objector on big subjects, over a longer global prompt and over asking the user more questions.
The user hears early that a base must be redone, accepting a few minutes more on open requests.

## Decision

- `APPEND_SYSTEM.md` only separates precise requests, done at once, from open ones, which read `skill://framing`. The table of bases lives in the skill.
- `objector` runs once, before building, when others will build on the subject and undoing it costs more than a day. The user sees its objection only when it holds.
- One optional idea with its reason replaces the `Further:` list. The dashboard still shows that list in older replies.

## Options considered

- The objector on GPT Sol, a second model family: on the crawler and two sound directions it raised a lesser objection every time, while Claude Opus named the skeleton twice and stayed silent on both sound ones.
- The council on every big subject: three reviews to read and merge, where one serious objection is wanted.
- The rules in the global prompt: every precise request would carry them.

## Confirmation

Review of a change to these three files, which replays an open request whose base is known to be wrong, a precise one, and a sound direction: the first names the base, the second starts at once, and `objector` answers `NO OBJECTION` to the third.
## Revisit when

Revisit when precise requests start with a framing, or when the objector objects to directions the user then keeps, in more than a few sessions.
