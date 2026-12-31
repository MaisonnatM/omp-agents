---
status: accepted
date: 2026-12-31
decision-makers: Maxence
governs:
  - templates/omp/agent/APPEND_SYSTEM.md
  - templates/omp/agent/extensions/real-choice/question.ts
  - templates/omp/agent/skills/grilling/SKILL.md
coexists:
  - 2026-11-11-agents-make-artifacts-on-their-own
  - 2026-11-26-context-files-keep-only-undiscoverable-global-lines
  - 2026-12-01-chain-dependent-calls-in-eval-through-a-prompt-rule-not-code-mode
  - 2026-12-07-ship-starts-itself-plans-through-a-grill-and-an-arena-and-runs-both-reviews-at-once
  - 2026-12-07-subagents-drop-the-main-sessions-tools-when-they-start
  - 2026-12-24-check-the-base-of-an-open-request-first
  - 2026-12-24-questions-leave-the-choice-to-the-user
---

# Every question offers to ask for the recommendation

In the context of questions that show no recommendation, facing a user who typed a request for it four times on 2026-12-30, we chose a "What do you recommend?" option in every list of options over showing the recommendation in the form and over leaving him to type the request.
He gets the agent's pick with one click and only when he wants it, accepting one more option to read and one more turn when he picks it.

## Decision

- Each list of options ends with "What do you recommend?" then "I don't know", in the user's language.
- When he picks the first, the agent names its pick and why, then asks again with the same options, so the choice stays his.
- `real-choice` refuses a form whose options lack either one; a form marked `data-batch` needs neither.

## Confirmation

`templates/omp/real-choice.test.ts` covers a form that lacks the option and one that has it.

## Revisit when

Revisit when he picks "What do you recommend?" for most questions, since the recommendation would then steer him as it did before 2026-12-24.
