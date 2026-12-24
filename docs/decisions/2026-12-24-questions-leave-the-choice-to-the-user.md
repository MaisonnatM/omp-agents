---
status: accepted
date: 2026-12-24
decision-makers: Maxence
governs:
  - templates/omp/agent/APPEND_SYSTEM.md
  - templates/omp/agent/extensions/real-choice.ts
  - templates/omp/agent/extensions/real-choice/question.ts
  - templates/omp/agent/skills/grilling/SKILL.md
coexists:
  - 2026-11-11-agents-make-artifacts-on-their-own
  - 2026-11-26-context-files-keep-only-undiscoverable-global-lines
  - 2026-12-01-chain-dependent-calls-in-eval-through-a-prompt-rule-not-code-mode
  - 2026-12-07-ship-starts-itself-plans-through-a-grill-and-an-arena-and-runs-both-reviews-at-once
  - 2026-12-07-subagents-drop-the-main-sessions-tools-when-they-start
---

# Questions leave the choice to the user

In the context of agents' questions, facing a user who picked the recommended option 85.5% of the time, we chose short questions with no recommended or preselected option, enforced by an extension, over marking the agent's advice in the form.
The user makes the choice himself and hears the agent's opinion after it, accepting that some answers take longer and that the agent decides alone what is easy to undo.

## Context

From 2026-12-10 to 2026-12-23, the recommended option was picked in 254 of 297 answered questions.
There were 203 forms, 20.3 per active day, with a median of 94 words.

## Decision

- The rule lives in one place, the Questions section of `APPEND_SYSTEM.md`; skills point to it.
- `real-choice` refuses an `ask` form over 60 words per question, with a preselected or recommended option, or whose options lack "I don't know".
- A form marked `data-batch` as a routine's, a Pilot's, or a review's list may be longer. The agent sets that mark itself, so the extension trusts it.
- `ask_for_session` keeps its `recommended` field, since the Pilot relays a step session's question.

## Options considered

- The written rule alone: omp's own description of `ask` tells agents to preselect their recommendation, which contradicts it.
- The advice shown folded in the form: it is still there before the choice.

## Confirmation

`templates/omp/real-choice.test.ts` covers each refusal and each exception.

## Revisit when

Revisit when questions often come back as "I don't know", or when agents mark ordinary questions as `data-batch`.
