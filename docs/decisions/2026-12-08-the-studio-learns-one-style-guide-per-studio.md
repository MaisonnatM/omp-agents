---
status: accepted
date: 2026-12-08
decision-makers: Maxence Maisonnat
governs:
  - src/shared/studio-style.ts
  - src/server/studio-style-*.ts
  - web/studio-style.ts
  - web/use-studio-style.ts
  - web/components/studio-style.tsx
coexists:
  - 2026-12-08-the-browser-studio-asks-the-session-for-takes-as-html-files
---

# The Studio learns one style guide per Studio, by appending only

In the context of a **Studio** whose takes should look like the app they redesign, facing where the learned style lives and how the user's edits survive later learning, we chose one `style.md` per Studio, beside its frame folders, that each capture and each kept take only appends to, with a `style.json` of every value it ever learned, over one guide per frame folder and over regenerating the guide from what was seen, to let a take kept on one page inform the takes of every other page with no agent turn, accepting that a value the user deletes stays out until they add it back by hand.

## Context

The plan asked for a `style.md` in each frame folder. A frame is one page of one app, and a session's Studio redesigns pages of the same app, so its colors, corner radius, type, and icons hold across frames. The guide is learned in the Browser and the server, with no agent turn, and the user edits it in the Style tab.

## Options considered

- **One guide per Studio, append-only (chosen):** every take prompt of every frame gets the same guide; a merge adds a bullet only for a value never seen, at the end of its section, so rewording, reordering, deleting, and prose all survive.
- **One guide per frame folder:** matches the plan's wording, but a new frame starts blank and a take kept on one page teaches nothing to the next.
- **Regenerate the guide from every sample, keeping a separate user section:** always current, but the learned part cannot be edited and a deleted value comes back at the next capture.

## Consequences

- Good: the user's edits are the guide; learning never rewrites a line.
- Good: keeping a take learns its CSS on the server, as the state is saved, so no client round-trip or agent turn is needed.
- Bad: a guide grows with each new value; the user prunes it, and a pruned value never returns on its own.
- Neutral: a Studio still belongs to one session, so another session's Studio learns its own guide.

## Confirmation

`src/shared/studio-style.test.ts`, `web/studio-style.test.ts`, and `src/server/studio-style-routes.test.ts` cover the merge keeping edits and deletions, the page probe, the take prompts, and the routes, including learning on keep.

## Revisit when

A Studio spans apps with different looks, or the user wants a learned value they deleted to come back.
