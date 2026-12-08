---
status: accepted
date: 2026-12-08
decision-makers: Maxence Maisonnat
governs:
  - web/components/studio-nitpicks.tsx
  - web/studio-nitpicks-model.ts
  - web/use-nitpicks.ts
  - src/shared/studio-nitpicks.ts
  - src/server/studio-nitpick-routes.ts
coexists:
  - 2026-12-08-the-browser-studio-asks-the-session-for-takes-as-html-files
---

# Studio nitpicks are patches the session writes beside the take

In the context of the **Studio**, facing how to review a take into small fixes the user can take one by one, we chose a **Nitpick** button that prompts the session to write a review file beside the take, a list of nitpicks each with a title, a why, and an exact before/after HTML patch, which the dashboard previews, accepts, dismisses, and undoes, over asking the session to write a new take per fix and over the dashboard generating fixes itself, to keep each fix reversible on the same take with no new agent runtime, accepting that a fix whose text the take no longer holds is **Outdated** and cannot be accepted.

## Context

The previous record left the nitpick review out of the first landing. A take is one HTML file the session's subagent writes; the Studio already sends prompts to the session and serves takes in the artifact sandbox.

## Options considered

- **A review file of exact patches beside the take (chosen):** each fix applies or reverts by replacing text found exactly once, so accepting, undoing, and previewing need no model call.
- **One new take per fix:** reuses the filmstrip, but floods it and loses the "take some fixes, not others" choice on one take.
- **The dashboard asks a model for fixes:** needs its own agent runtime, which the Studio decision avoided.

## Consequences

- `<n>-<slug>.nitpicks.json` sits beside `<n>-<slug>.html`; the server records each decision in it and rewrites the take atomically, one decision at a time per take.
- A patch whose `before` is missing or appears twice never applies, so a take edited since the review shows those nitpicks as Outdated.
- Accepting changes the take file in place, so the original take is only recoverable through Undo.

## Confirmation

`src/server/studio-nitpick-routes.test.ts` and `web/studio-nitpicks-model.test.ts`.

## Revisit when

Fixes need to change several places at once, or reviews must survive edits to the take that move the patched text.
