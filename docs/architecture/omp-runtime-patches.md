# omp runtime patches

The five runtime patches in `patches/`, which [omp modules](omp-modules.md) describes one by one, are written against upstream tag `v19.4.0`.
Each applies on its own; from a clean checkout of that release, apply all five, run their tests, and build the CLI:

```sh
for p in paid-cursor-fallback runtime-tool-contracts cursor-dynamic-tools-rule credit-balance-fallback lazy-mcp; do git apply /absolute/path/to/omp-agents/patches/omp-19.4.0-$p.patch; done
bun install --frozen-lockfile
bun --cwd=packages/ai test test/auth-storage-model-usage-health.test.ts test/cursor-usage.test.ts test/cursor-system-prompt-history.test.ts test/rate-limit-utils.test.ts test/anthropic-stream-envelope.test.ts
bun --cwd=packages/coding-agent test test/paid-cursor-routing.test.ts test/tools/tool-commands.test.ts test/agent-session-tool-rebuild-skip.test.ts test/agent-session-retry-fallback.test.ts test/mcp-lazy-stdio.test.ts
bun --cwd=packages/coding-agent run gen:bundle
```

A source checkout needs the matching pi-natives addon in `packages/natives/native/` before those tests.
Build once with all five applied, since a CLI built without one of them drops it.
Install the rebuilt `dist/cli.js` together with the files `gen:bundle` writes beside it, the `CHANGELOG-*.md`, `docs-index.generated.txt`, and data files the bundle loads by name, over the installed `pi-coding-agent/dist/`.
Keep the old data files beside the new ones until every running session restarts, since a running session loads them by its own hashed names.
Then copy each source file the patches change or add, as `git diff --name-only v19.4.0 -- packages/ai/src packages/coding-agent/src` and `git ls-files --others --exclude-standard -- packages/ai/src packages/coding-agent/src` list them, over or beside the installed one in `pi-ai/src/` or `pi-coding-agent/src/`, keeping a rollback copy of everything replaced and a list of the files added, such as `usage-aware-routing.ts`.
MCP servers run in omp's daemon, so restart it after installing the lazy MCP patch.
Already-running sessions keep their loaded code until restarted.

## Lazy MCP servers

Stock omp runs MCP servers in its daemon: it starts a stdio server on the first request its shared discovery cache cannot answer, stops it after `mcp.idleStopMinutes` (5 by default) without a call, and starts one that exits again only on its next call.
It keeps a server that has handled a tool call running until the session ends, though, as if every call held session state.
`omp-19.4.0-lazy-mcp.patch` marks each stdio server that is not a browser server as having stateless calls when `OMP_MCP_LAZY=1`, which the dashboard sets for every session it starts, so it stops after the idle window even after calls, in `pi-coding-agent/src/mcp/manager.ts` and `pi-coding-agent/src/mcp/host/endpoint.ts`.
A browser server, one of omp's browser names or a command naming `chrome-devtools-mcp` or `obscura`, keeps its pages until the session ends.
[Its record](../decisions/2026-11-30-only-the-idle-stop-after-calls-stays-in-the-lazy-mcp-patch.md) says why.
