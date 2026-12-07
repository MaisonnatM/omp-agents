---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/extensions/*.ts
supersedes:
  - 2026-11-08-subagents-drop-the-user-session-tools
---

# Subagents drop the main session's tools when they start

In the context of the starter kit's extension tools, which omp loads again in every task subagent, facing a record whose list named `user_todo`, `user_note`, and `user_event`, which left with the todo, note, and calendar features, and missed the tools added since, we chose to keep the rule, each owning extension removes its own tool in a `session_start` handler when `ctx.agent.kind` is `sub`, and to name the tools it covers now: `end_session`, `land`, `ship_stage`, `arena`, `artifact`, `project_list`, and `project_update`.
Subagent requests stay small and the rule sits beside each tool, accepting one small handler per extension and that a subagent cannot ask for these tools.

- The superseded record's reasons against one central list, `defaultInactive`, a payload rewrite, and `xd://` devices still hold.
- `end_session`, `land`, `arena`, and `artifact` also refuse a subagent's call, for an agent file that names the tool.
- `project_memory` stays in subagents to read memory, and refuses a subagent's change to it.

## Confirmation

The `session_start` handlers in `templates/omp/agent/extensions/` filter each tool out with `ctx.agent.kind === "sub"`.
