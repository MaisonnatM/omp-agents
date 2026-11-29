---
name: mistakes-to-lint-rules
description: Turn a mistake made twice into a helper and a lint rule. Use when the user corrects the same mistake a second time, a reviewer flags the same thing again, or a lesson repeats in LEARNINGS.md or project memory.
---

# Mistakes to lint rules

A lesson written down is advice an agent can skip; a lint rule fails the check every time.
When the same mistake shows up a second time, make the right way easy and the wrong way fail.

## Steps

1. Name the mistake as a pattern a check can see in code, such as a call, an import, or a string, and the right way as the code that replaces it.
   Done when you can write one example that breaks and one that passes.
2. When the right way takes more than one line, put it in a helper, next to the code it serves, and move every existing caller onto it.
3. Ban the wrong way with the repository's lint setup.
   When the repository documents how to add a rule, such as a section in `CODING_STANDARDS.md`, follow it.
   Otherwise prefer a rule the linter already ships, and write a custom one only when none fits.
   The rule's message names the helper or the right way, so the agent that hits it knows the fix.
4. Count the rule's hits across the repository and fix them all in this change.
   When there are too many for one change, record them in the linter's baseline or suppression file the way the repository does, and say how many remain.
5. Run the lint check and see the breaking example fail and the passing one pass.
6. Remove the lesson from `LEARNINGS.md`, project memory, or the rules file it came from, since the rule now carries it.

## When no rule fits

Some mistakes are judgment, such as a design choice, and no check can see them.
Say so, and keep them as one line in the repository's rules file instead.
