---
status: accepted
date: 2026-12-08
decision-makers: Maxence Maisonnat
governs:
  - web/components/studio*.tsx
  - web/studio-model.ts
  - src/server/studio-routes.ts
---

# The Browser's Studio asks the session for takes as HTML files

In the context of a Paraframe-style design board for one user, facing where it lives and who draws the redesigns, we chose a **Studio** view in the Browser panel tied to the session, whose takes the session's own agent writes as standalone HTML files through one subagent per take, over a sidebar page per Workspace and over a hidden session the server drives per board, to reuse the session's model, context, and app knowledge with no new agent runtime, accepting that a Studio belongs to one session and that takes arrive only when that session's turn runs them.

## Context

The Browser already has a **Canvas** of live frames and a capture of its page, and a session can already spawn subagents and write files. The tool serves one user on one machine, so no sharing, comments, or MCP server are needed.

## Options considered

- **Studio in the Browser, the session generates takes (chosen):** no new process or storage owner; the prompt names each take's path under the session's artifacts directory.
- **A sidebar page per Workspace:** boards outlive sessions, but each action needs a session to run in, so it would rebuild session plumbing.
- **A hidden session per board:** isolates the main session's context, but adds a session the user never sees and its lifecycle to manage.

## Consequences

- Frames and takes live under the session's artifacts directory in `studio/`, so ending or deleting the session's files removes its Studio.
- A take is ready when its file exists; the Studio shows requested takes as generating until then.
- The first landing leaves out the nitpick review and the learned style guide.

## Confirmation

`web/studio-model.test.ts` and `src/server/studio-routes.test.ts`.

## Revisit when

Boards must outlive sessions or span several, or takes need a model the session does not run.
