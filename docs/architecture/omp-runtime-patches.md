# omp runtime patches

The six runtime patches in `patches/`, which [omp modules](omp-modules.md) describes one by one, are written against upstream tag `v19.4.0`.
Each applies on its own, and all six apply together.
`scripts/omp-patch.ts` applies them to a clean omp checkout at the installed release, builds, and installs the result:

```sh
git -C <omp checkout> checkout v19.4.0
bun scripts/omp-patch.ts <omp checkout>
```

It refuses a checkout that is not clean at `v<version>`, the installed package's version, and a version `patches/` has no patch for.
It fetches the release's pi-natives addon into `packages/natives/native/` with `npm pack` when the checkout has none, runs `bun install --frozen-lockfile`, then each test file the patches add or change, and stops on the first failure, before installing anything.
It builds the bundle (`gen:bundle`) and the compiled binary (`build`) once with every patch applied, since a CLI built without one of them drops it.
It installs the bundle's files over the installed `pi-coding-agent/dist/`, keeping the old hashed data files beside the new ones, since a running session loads them by its own names, and copies each source file the patches change or add over or beside the installed one in `pi-ai/src/` or `pi-coding-agent/src/`, where the dashboard imports omp's modules from.
It installs the compiled binary as `pi-coding-agent/dist/omp`, and over a compiled `omp` on PATH at the same version, so the terminal runs the same patched omp.
Each file is written beside its target and renamed over it, so a running omp keeps its old file.
Every file replaced is copied first under `<data dir>/omp-rollback/<version>-<time>/`, whose `rollback.json` lists it and each file added.
Last, it writes `pi-coding-agent/omp-agents-patches.json`: the version, the patches applied, and the size and modification time of `dist/omp`.
Restart omp's daemon, since MCP servers run there, and the dashboard; already-running sessions keep their loaded code until restarted.
A reinstall of the package removes `dist/omp` and the stamp with the patches, so rerun the script after it.

## Which omp a session runs

`ompLaunchFor` in `src/omp/resolve.ts` picks the command every session and omp CLI call runs, so a session never runs an omp older than the one on PATH:

1. PATH's compiled `omp` when the package is older than it, which `omp update` leaves behind by installing its compiled binary instead of the package. The server logs a warning naming both versions and the install command, and the omp update notice offers the newer release; the dashboard still imports the older package's modules, and no patch runs.
2. The patched compiled `dist/omp` while the stamp names the package's version and the binary's size and modification time. It reaches RPC `ready` about 3× faster than the bundle and holds about 75 MB less.
3. Otherwise the package's bundle on the server's Bun, `dist/cli.js`, patched or not.

`OMP_PACKAGE_DIR` skips PATH's binary: the chosen package runs as in 2 or 3.

## Slim session state

Each `get_state` answer carries the session's system prompt and every tool's schema, about 75 KB of a 77 KB answer, and the dashboard asks for it on every turn end and settings change without reading either.
`omp-19.4.0-slim-get-state.patch` leaves both out when `PI_RPC_SLIM_STATE=1`, which the dashboard sets for every session it starts, in `pi-coding-agent/src/modes/rpc/rpc-mode.ts`; RPC's wire schema already marks both fields optional.
An unpatched omp ignores the variable and answers in full.

## Lazy MCP servers

Stock omp runs MCP servers in its daemon: it starts a stdio server on the first request its shared discovery cache cannot answer, stops it after `mcp.idleStopMinutes` (5 by default) without a call, and starts one that exits again only on its next call.
It keeps a server that has handled a tool call running until the session ends, though, as if every call held session state.
`omp-19.4.0-lazy-mcp.patch` marks each stdio server that is not a browser server as having stateless calls when `OMP_MCP_LAZY=1`, which the dashboard sets for every session it starts, so it stops after the idle window even after calls, in `pi-coding-agent/src/mcp/manager.ts` and `pi-coding-agent/src/mcp/host/endpoint.ts`.
A browser server, one of omp's browser names or a command naming `chrome-devtools-mcp` or `obscura`, keeps its pages until the session ends.
[Its record](../decisions/2026-11-30-only-the-idle-stop-after-calls-stays-in-the-lazy-mcp-patch.md) says why.
