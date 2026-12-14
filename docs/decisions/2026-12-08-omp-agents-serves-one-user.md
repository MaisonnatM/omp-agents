---
status: accepted
date: 2026-12-08
decision-makers: Maxence Maisonnat
governs:
  - README.md
---

# omp-agents serves one user

In the context of omp-agents, a dashboard that runs on one computer for the one person who uses it, facing plans and agents that kept proposing team sharing, comments, and multi-user access to its MCP server, we chose to scope every feature, plan, and assessment to that one local user, over designing for a team.
Features stay small and need no accounts, roles, or permissions, accepting that sharing a session or a plan with someone else takes a tool outside the dashboard.

## Confirmation

Review: a plan or change that adds a second user, team sharing, comments, or per-user permissions goes against this record, and must supersede it first.

## Revisit when

The dashboard gets a second regular user, or a feature needs another person to act inside it.
