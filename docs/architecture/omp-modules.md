# omp modules

The server imports omp's own modules from the installed package, so it does not reimplement a protocol, the encryption, or the session-file format, and it always speaks the same version as the sessions it shows.
`src/omp/modules.ts` loads every module once and checks at startup that each export this app uses exists, naming the omp version and the missing export when one does not.
It casts each module to an interface in `src/omp/module-types/`, the subset of omp this app reads.
Those files hold only types, so the app imports a type from them directly and every value from `modules.ts`, whose import runs every check.
It finds the package through `omp` on `PATH`, or `OMP_PACKAGE_DIR` when set; with a Bun global install that is `~/.bun/install/global/node_modules/@oh-my-pi/pi-coding-agent`.
`scripts/omp-files.ts` lists the other omp files the app depends on, each with what the app uses from it.
`bun run omp-release` checks a new omp release against these modules and that list; the [omp release skill](../../.agents/skills/omp-release/SKILL.md) says how to read its report.

## Runtime patches

Seven runtime patches change omp itself, each kept in `patches/` with its regression tests against upstream tag `v19.8.12`, commit `a3ee8733b028`; port and verify them before applying them to another release.
Installing or upgrading stock omp removes them all.
omp's own update replaces only the compiled `omp` on `PATH`, so when that one is newer than the package and `patches/` holds patches for its version, the server that owns the unattended work installs the package at that version and runs `scripts/omp-patch.ts` on a clone of omp's sources, in the background (`src/server/omp-package.ts`).
It tries a version once until the server restarts, and logs a failure; with no patches for the version it does nothing, and after any other install you run the script yourself.
`scripts/omp-patch.ts` applies, tests, builds, and installs all seven.

- `omp-19.8.12-paid-cursor-fallback.patch` adds the opt-in `retry.paidFallback` setting, which the [routing policy](../../templates/omp/agent/docs/model-routing.md) describes with its billing limits.
- `omp-19.8.12-runtime-tool-contracts.patch` lists MCP tools by name per server in tool-command mount notices; an unknown tool command gives a short discovery hint rather than dumping the mounted inventory.
- `omp-19.8.12-credit-balance-fallback.patch` keeps the regression tests that Anthropic's 400 `credit balance is too low` is a usage limit that moves the session to the next fallback entry and keeps the key skipped until its backoff ends; omp 19.7.0 matches the phrase itself, and [its record](../decisions/2026-11-07-a-spent-api-key-is-a-usage-limit-in-a-runtime-patch.md) says why.
- `omp-19.8.12-usage-health-sees-new-logins.patch`: model usage health adopts accounts another process logged in, so a provider connected mid-session counts.
- `omp-19.8.12-lazy-mcp.patch`: lazy MCP servers.
- `omp-19.8.12-slim-get-state.patch`: slim session state.
- `omp-19.8.12-rpc-sees-new-models.patch`: switching a running session to a model its list lacks re-reads the shared model cache first, and listing its models refreshes a list older than two hours, so a model released after the session started can be picked.

The `ask` form patch is gone: since omp 19.1, RPC mode sends an `ask` call's whole form as one `extension_ui_request` with `method: "form"` and its `html`, and expects `data` keyed by field name; `parseRpcRequest` in `src/user-requests.ts` reads it.

## What a release can break

The app copies these omp rules instead of calling them, or depends on behavior no export check catches; a release that changes one needs the app's copy checked.

- `src/omp/forget-sessions.ts` mirrors omp's private `deleteHistoryRowsForSessions`, so a change to `history.db`'s tables breaks it.
- `src/omp/isolation.ts` repeats omp's private `stopRetainedMount`: `isoStop` on the first of the `m` and `merged` folders a sandbox holds.
- For an ovnfs-backed sandbox, `src/omp/isolation.ts` runs the recorded command's `--json status`, which never starts a daemon, checks its `version` against `PROTOCOL_VERSION`, and tears down the `start` checkout and then the judged one over `callSocket`, in the order `omp worktree clear` does; an `OvnfsError` with code `not_found` reads as already removed.
- `startOwnedService` in `src/omp/daemons.ts` mirrors omp's `startService` and keeps the service until stopped rather than on its own connection's lease.
- The Settings › omp memory page mirrors the async `MnemopiSessionState.editScopedMemory`, `mnemopiBackend.clear`, and the row visibility rules of omp's `get`, since those need a running session, and reads facts from the `facts` table, since omp lists none.
- `src/omp/extension-kit.ts` copies `ExtensionAPI` and the tool context by hand; extension tools use omptype's TypeBox shim (`@oh-my-pi/omptype/typebox`), not `@sinclair/typebox`.
- An extension reads its flags when a turn starts, because omp applies command-line flags only after every extension has loaded.
- omp awaits `session_start`, `before_agent_start`, and a tool's `execute` under a 30-second timeout, so those hooks and tools may wait on git or a file.
- `RpcClient` drops `extension_ui_request` and `session_info_update` frames, so `src/omp/rpc.ts` reads them from its own copy of omp's stdout (`UNROUTED_FRAMES`).
- `RpcClient` has no method for `set_session_name`, which sets a `"user"` title and emits no event, so `rename` in `src/dashboard-session.ts` writes the frame and then reads `get_state`.
- `agent_end` adds `awaitingAsyncWork: true` when only a background job's result can resume the run; `yielded: true` does not single that case out.
- omp's eval kernels, subagents, and background jobs lead process groups of their own, so only a walk of the process tree finds them, and only while omp runs.
- A host tool stays registered through `newSession`, `switchSession`, and `/move` in one process, and one without `loadMode: "essential"` is only discoverable.
- The same extension at two paths loads twice, since omp dedupes extensions by path only.
- `renameSessionFile` in `src/omp/sessions.ts` claims omp's session lease before it loads the file, as omp's session picker does; omp gives a `bun test` process a lease directory of its own.
- RPC `switch_session` opens only the file it is given, so `continuationOf` in `src/omp/sessions.ts` follows `findSessionContinuation` for a resume and the past list.
- Worktree protection and private purges read a session header through `readSessionHeader`, capped at 1 MiB, instead of the listing cache, which a replacement that keeps size and modification time fools.
- `endsMidTurn` checks the branch from omp's resolved leaf, since a late `model_usage` entry is written last but points back at the leaf.
- `src/omp/gc.ts` runs `omp gc --json` because `runGcCommand` prints its report and would run every phase in the server's process.
- The settings panel skips `createSettingsHost`, which reads omp's global `settings` instance rather than one loaded for a workspace.
- `discoverProjectCode` passes `providers` and `filter` to `loadCapability` to match what omp's extension and custom tool loaders actually load.
- omp refuses a plugin's skill with an unknown top-level frontmatter key or a non-string `metadata` value, so `src/omp/workflows.ts` reads the `workflow` tag from `metadata.tags`.
- omp's plugin registry reader returns an empty registry on a parse error, so `assertRegistryReadable` validates it before a mutation.
- An Anthropic API key is filed under `anthropic-api` with `source: "login"`, and `src/omp/api-credits.ts` adds that provider to `models.yml` with `auth: none`; `oauth.login` stores a string result under the method id, and a broker snapshot does not hold the real OAuth refresh token, so the provider's whole credential set is never replaced.
- `pi-ai`'s Anthropic provider still edits a request body after the `before_provider_request` hook, and compaction, branch summaries, and titles never reach the hook, which `templates/omp/agent/extensions/cache-tail.ts` allows for.
- The starter kit's `redact-secrets.ts` repeats the XDG rule of omp's history and blob directories.
- RPC still has no field for a session's actual advisor enabled state.
