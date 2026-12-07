---
status: accepted
date: 2026-11-30
decision-makers: agent
governs:
  - patches/omp-*-lazy-mcp.patch
supersedes: 2026-11-27-mcp-servers-start-on-their-first-call-through-a-runtime-patch
---

# Only the idle stop after calls stays in the lazy MCP patch

In the context of porting the runtime patches to omp 19.3.0, facing an omp that now runs MCP servers in its daemon with lazy start, a shared discovery cache, and an idle stop, but keeps any server that has handled a tool call until the session ends, we chose to shrink the lazy MCP patch to marking non-browser stdio servers as having stateless calls under `OMP_MCP_LAZY=1`, over dropping the patch and over porting the 19.0.0 manifest cache onto the daemon, to keep a called server from running for the rest of the session, accepting a smaller sixth patch to apply and rebuild after each omp upgrade.

## Context

omp 19.3.0's changelog moves MCP servers into the omp daemon, with "lazy startup, idle shutdown, shared discovery caching".
The `MCPManager` code, `tool-cache.ts`, and the deferred tools the 19.0.0 patch changed are gone.
A stdio server that speaks the older protocol, which starts with an `initialize` handshake, is treated as holding session state once it handles a call (`packages/coding-agent/src/mcp/host/endpoint.ts:1252` at `v19.3.0`), so it runs until the session ends, which is what the 2026-11-27 record set out to stop.

## Options considered

- Shrink the patch to a `statelessCalls` flag the manager sets on each non-browser stdio server when `OMP_MCP_LAZY=1`, so the endpoint stops it after `mcp.idleStopMinutes` even after calls. Chosen.
- Drop the patch: no code to carry, but every server a session calls once keeps running until that session ends.
- Port the 19.0.0 manifest cache and idle timer onto the daemon: duplicates what upstream now does itself.

## Consequences

The idle window is `mcp.idleStopMinutes`, 5 minutes by default, instead of `OMP_MCP_LAZY_IDLE_MS`, 10 minutes, which is gone.
Lazy start, the shared cache, and no restart on exit now hold for every session, with or without `OMP_MCP_LAZY`.
A browser server still keeps its pages until the session ends, and a server with an open resource subscription stays up.
The change applies only once the omp daemon restarts on the patched files; an unpatched daemon ignores the flag.

## Confirmation

The patch's tests in `mcp-lazy-stdio.test.ts`: a called server stops when idle and the next call starts it again, a browser server stays running, a server that exits is not restarted, and without `OMP_MCP_LAZY` a called server keeps running.

## Revisit when

Upstream omp stops treating a called stdio server as stateful, which makes the patch redundant.
