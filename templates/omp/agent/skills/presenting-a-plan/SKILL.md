---
name: presenting-a-plan
description: The shape of a plan shown to the user. Use before presenting a plan, a proposal, or a recommendation.
---

# Presenting a plan

Present every plan, proposal, or recommendation in the final-answer format, in plain words with no jargon.
The bold first line is the recommendation; the choice waiting on the user goes on **Needs you:**.
Below it, at most three bullets on why, cost, and risk, only those with something to say; mark a guessed number as a guess.
When the plan adds, removes, or reorders steps in a workflow, put a mermaid flowchart of the new flow after the first line, with the changed step highlighted.
Leave out file paths, line numbers, principle names, measurements, evidence lists, and rejected alternatives unless the user asks; a table only when the user must compare three or more options.
When a plan has several steps, group them into waves: steps in one wave touch different files and wait on none of each other, so they run at the same time, and the flowchart draws each wave as side-by-side branches.
When two or more steps of a wave are each big enough to land on their own branch, offer to start a session for each through `start_sessions`, which asks the user before any starts; slices of one change stay subagents of this session.
