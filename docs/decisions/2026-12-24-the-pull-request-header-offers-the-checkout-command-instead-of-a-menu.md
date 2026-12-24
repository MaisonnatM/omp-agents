---
status: accepted
date: 2026-12-24
decision-makers: Maxence Maisonnat
supersedes:
  - 2026-10-22-pull-request-checkout-starts-its-worktree-session-on-the-server
governs:
  - web/components/pull-requests/pr-details/header.tsx
---

# The pull request header offers the checkout command instead of a menu

In the context of a pull request's header, facing a **Check out** menu that almost nobody used, we chose to keep only the copyable `gh pr checkout <number>` command over keeping the menu with its server route, to have one less control in the header and no second way to start a session on a pull request, accepting that a checkout now takes a paste into a terminal.

## Context

The menu checked a pull request out in a worktree with a new session on it, or in the checkout the page knew.
It had 6 uses in 30 days, the last on 2026-12-07, and no session or routine has used it since 2026-12-09.
It needed its own route, git and GitHub steps, wire parser, and tests.
The header already showed the command, and the quick actions that change a branch already start their session in a worktree on it.

## Options considered

- Keep the menu: one click opens a session on the branch, but its code and its place in the header serve about one use every five days.
- Keep only the command: `gh` handles forks and upstreams itself, and the dashboard runs nothing.

## Consequences

- The header has one control less, and the dashboard no longer switches a checkout's branch from a pull request's details.
- Whoever wants the branch in a worktree of its own without a quick action adds that worktree by hand.
- The dashboard no longer warns when a local branch is not at the pull request's latest commit.

## Confirmation

`web/components/pull-requests/pr-details/use-condensed-header.test.ts` covers when the header folds away the lines that hold the command.
No test reads the header's controls, so a review checks that the command stays in the header and that no checkout control or route comes back.

## Revisit when

Confidence is high, since the counts are low and the command covers the need.
Reopen this if people often ask for a session on a pull request's branch that no quick action starts.
