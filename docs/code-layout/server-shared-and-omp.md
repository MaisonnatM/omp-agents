# Server: shared types, omp facades, analytics, and subprocesses

- `src/shared/`: every type that crosses the socket or the HTTP API, one file per domain.
  Each answer a polled store keeps in localStorage has its decoder beside its type: `decodePullRequestList`, `decodeIntegrationsAnswer`, and `decodeAnalytics`, which check every field of the type.
  `protocol.ts` holds `ServerMsg` and `ClientMsg`; `sessions.ts` the roster and past rows (`RosterHost`, `PastSession`), views, user requests, and starts; `transcript.ts` the transcript items, changed files, and images; `github.ts` the pull request and pull request list shapes; `accounts.ts` the MCP integrations and their OAuth client setups; `git.ts` the checkouts and branches; `models.ts` the models, routing, plan usage, and omp's files; `notices.ts` the bell's notices; and `analytics.ts` the Analytics section.
  `artifacts.ts` holds `ArtifactSave`, `ArtifactKind`, branded `Sha256`, `VersionName`, `ARTIFACT_VERSIONS_DIR`, and the record and version-name parsers.
  `artifacts.test.ts` checks those boundaries, including relative identities and short change notes.
  `agent-settings.ts` holds omp's settings by tab, their controls, and one setting's edit; `omp-memory.ts` holds omp memory's owned setting ids, clearable backends, a workspace's store, and its edits.
  `session-controls.ts` holds the context actions, compaction and advisor state, goal slots and changes, their socket parsers, and the composer's `/goal` translation.
  `agents.ts` holds the discovered-agent new-session preview, model-resolution states, override selectors and their guard, and the one `AGENT_SETTINGS` table of Settings › Agents' owned ids.
  `storage.ts` holds cleanup steps, parsed requests, the native report subset, sandbox plans and results, package cache plans and results, all twelve editable rule ids, and the shared `CleanupBusy` refusal; `storage.test.ts` checks the phase allowlist and sandbox request bounds.
  `transcript.ts` also holds `PromptAuthor` and `promptAuthor`, which tell the user's text from hidden dashboard prompts, and `skillInvocation`, a `/skill:` prompt as typed, which every reader and writer of one joins with.
  The transcript, trajectory, queued rows, withdrawn messages, live title's `/rename`, and past title use that classification, so a dashboard prompt is never presented as the user's own.
  `transcript.ts` also holds `PromptItem` and `isPrompt`, the user's prompt that opens a turn.
  `transcript.ts` also holds `MEDIA_FILE_TYPES` and `mediaUrl`, the `GET /api/media` address of an image or video on this computer, which the media tree and the media section build; a path in agent text builds it with its session lookup through `mediaFileUrl` in `web/file-paths.ts`.
  `mcp-servers.ts` holds the rows and bodies of Settings › MCP servers, and `mcp-catalog.ts` the catalog of remote servers it offers.
  `mcp-status.ts` holds `McpRemoteStatus` and `McpTool`, where omp stands with a remote MCP server, which an integration's `McpConnection` in `accounts.ts` and a server's `McpServerStatus` in `mcp-servers.ts` both build on.
  `newSessionRequest` in `sessions.ts` builds a new-session start with every option not given defaulted, for the socket's parser and its tests.
  `SessionFacts` in `sessions.ts` declares a session's pull requests, /ship stage, worktree, and branch once, and `RosterHost` and `PastSession` extend it.
  `parseNewSessionRequest` there checks one, with `parseImages`, `parseModel`, `parseThinking`, and `parseSkill`, for the socket's `start` and a start kept in `scheduled.json`; `parsePullRequest` in `github.ts` checks a pull request's owner, repository, and number.
  The routine shapes (`Routine`, `RoutineRun`, `RoutineChange`) live in `src/routines.ts`, which the socket messages import.
  `selectorOf` names a model as `provider/id`, which both session transports and the model picker use, and `pullRequestUrl` a pull request's GitHub page, which the server's prompts and the page's links share.
  `prompt-files.ts` holds the files a prompt carries as text: `withFiles` and `splitFiles`, which put them after the typed text and take them back off, `plainText`, which tells a text file, and the limits and body of `PUT /api/attachment/document`.
  `session-visuals.ts` holds the `mermaid`, `chart`, and `skill-map` fences' rules, `mermaidKind`, `parseChartSpec`, and `parseSkillMap` with their limits, which the page checks a fence with and the session visuals extension tells the model.
  `dictation.ts` holds dictation's settings, its events, `MAX_CAPTURE_ID`, the longest capture id `src/server/wire.ts` takes, `DICTATION_BUSY`, the refusal while another composer dictates, `blockedByWorkspace`, and `processingText`, the words that say where speech is transcribed.
  `processes.ts` holds a live session's `SessionProcesses`, the `LiveSessionProcesses` list entry that adds its instance id, the `ProcessStop` request, **Start dev server**'s `DevServerRequest` and its answer `DevServerStart`, and `ProcessSettings` with its choices and `parseProcessSettings`.
  `readiness.ts` holds the terminal-session access and starter-kit counts Get started reads; `startup.ts` holds only the Node-safe missing-omp error/exit and install-command contract, which the desktop can import before a server exists.
  `extensions.ts` holds Settings › Extensions' packages, contributions, catalogs, providers, install targets, mutations, and asynchronous script approval states.
- `src/omp/`: the facades over omp's modules: `modules.ts` loads them, each cast to its interface in `module-types/`, one types-only file per area of omp, `resolve.ts` finds the package and its CLI and reads its `package.json` with `readManifest` without a module-level lookup, and `ompLaunchFor` picks the omp sessions run: PATH's newer compiled omp with a warning, the patched compiled build `scripts/omp-patch.ts` stamped, or the bundle.
  `install.ts` holds the process's one resolved installation.
  `collab.ts`, `rpc.ts`, `sessions.ts`, `stats.ts`, `config.ts`, `agent-settings.ts`, `memory.ts`, `discovery.ts`, `mcp.ts`, `models.ts`, `model-updates.ts`, `release.ts`, `prompts.ts`, `documents.ts`, `isolation.ts`, `turn-failure.ts`, and `daemons.ts`, the daemon brokers' services, the stop of one, and the start of one a session owns, wrap one area each.
  `forget-sessions.ts` removes what omp keeps of a session outside its file, its prompts, recap, and title in `history.db` and its outside-root marker, as `omp gc` does for an archived one, for a private session's end.
  `usage.ts` reads Claude's raw billing through native `AuthStorage.usage.reports` and attaches it to the CLI report for the same account.
  `discovery.ts` keeps the name omp resolves for each skill and command and each skill's parsed frontmatter, and `workflows.ts` joins them by name for Settings › Workflows.
  `discovery.ts` also lists the project files and MCP servers omp would load with `discoverProjectCode`, and `forgetReadFiles` empties omp's capability file cache.
  `extensions.ts` wraps omp's marketplace/plugin managers, registry skill client/installer, and provider settings; `module-types/extensions.ts` declares and startup-checks their native contracts.
  `scoped-discovery.ts` binds read-only settings to one native discovery read at a time across settings, prompts, project code, MCP, and Extensions.
  `config.ts` exposes the shared `configWrites` lane and canonical setting/global-write helpers for model routing, terminal sharing, raw config edits, and Extensions settings.
  `rpc.ts`'s `startRpc` takes an `AdmittedLaunch`, an `RpcLaunch` with the required `admit` it awaits before omp spawns; see [Project trust](../architecture/project-trust.md).
  `module-types/rpc-host-tool.ts` holds `RpcHostTool`, the tool this process serves to a session over RPC, which `rpc.ts` registers.
  `context-index.ts` keeps the context-source index beside omp-stats' database: each request of each session file split by source, re-read only for files that changed.
  `dictation.ts` holds `dictationSettings`, omp's speech-to-text settings for a directory, and `startDictation`, one capture through omp's RPC dictation bridge, which answers the settings instead where dictation is off; it opens omp's settings and model registry with `openRegistry` in `models.ts`, and `module-types/speech.ts` types the omp modules they load.
  `session-visuals-extension.ts` is the omp extension, loaded with `-e`, that appends the two visual fence formats, the `review-pages` list that `web/review-pages.ts` reads, the `before-after` list that `web/before-after.ts` reads, and on a Cursor model `CURSOR_TOOLS_PROMPT`, to the system prompt of a session the dashboard starts, resumes, or forks; `sessionVisualsExtension` in `src/server/resources.ts` names its file, a bundle beside `server.js` in the packaged app.
  `session-visuals-extension.test.ts` checks that only a Cursor model's turn gets that paragraph.
  `fake-extension-api.ts` is the stand-in for omp's extension API that the extensions' tests load an extension with.
  `gc.ts` runs native dry runs and single-phase applies, parses even a nonzero exit's JSON report, measures storage, and reads cleanup rules and the background compression log.
  Its `storageUsage` builds `AgentSettingRow`s through `agent-settings.ts`'s `rowOf` from one native settings load; workspace override ids travel separately so Storage keeps the global rows editable.
  `gc.test.ts` checks report validation, native preview and apply against an isolated fixture directory, global rule rows with workspace overrides, and refusal of a live native cleanup lock.
  `module-types/config.ts` also declares the background compression log export loaded by `modules.ts`.
- `src/readiness.ts`: the read-only starter-kit snapshot, using native settings and marketplace registries plus the installer-owned non-forced plan, and whether pstack is installed and how many of its skills are linked; see [Get started](../architecture/get-started.md).
- `src/activity.ts`: `foldActivity`, which folds the stored activity rows into Settings › Activity's uses, last uses, moves between views, time on each view, and days; `src/shared/activity.ts` holds the key pattern, `CONTROLS`, `ACTION_MESSAGES`, and the answer's decoder.
  `src/shared/activity-event.ts` holds one event and its kinds, which the socket protocol imports, so the protocol does not import `activity.ts`.
- `src/analytics.ts`: merges Claude Code's and Codex's requests into omp-stats' `StatsRead` with `withForeignUsage`, then folds per-file rows into sessions and workspaces.
  It joins each saved session's `SessionSummary`, its file, its title, and the workspace it counts in, without reading transcripts.
- `src/context-sources.ts`: splits a request's input by source, from its context messages and a subagent's recorded system prompt, and folds the index's rows into the Analytics tab's context-source report.
- `src/proc.ts` runs subprocesses with the environment as this process holds it then, and `runShell` a routine's shell command, `src/json.ts` narrows untyped JSON (`isObject`, `isNonEmpty`, `isSafeInteger`, `isDay`, `str`, `oneOf`, `isTexts`, `errorText`), `src/fs.ts` replaces a file through a temporary one beside it and holds `JsonFile`, the load/save store behind the dashboard's own JSON files, such as `interrupted.json`, `unread/<port>.json`, `routines.json`, `scheduled.json`, `workspaces.json`, `pins.json`, `processes.json`, `review-drafts.json`, `notices.json`, and `settings-sync.json`.
  `childEnv` in `src/proc.ts` is that environment without the server's own `PORT` and `OMP_AGENTS_PARENT`, which the omp sessions, the terminal panel's shells, routine commands, and a `run` with `child: true`, such as a pull request rebase's git hooks, get, so a server an agent starts neither takes the dashboard's port nor exits when its stdin ends.
  A `JsonFile`'s `save` writes once per event-loop turn however many changes arrive in it, and `flushJsonFiles` retries every dirty value as the server stops or exits.
  `flush` reports success and retains a failed write for a later retry.
  `ReducerFile` wraps `JsonFile` for reducer-backed lists, loads the value or an empty one, and saves only when a change gives a new value.
  Settings sync reads and replaces one whole through `json`, the value as its file holds it, `parse`, the file's own parser, and `replace`.
  A `shared` reducer holds `templates/omp/agent/extensions/github/owner-lock.ts`'s `OwnerLock` at `<path>.lock` across reload, reduction, and immediate persistence.
  A failed shared write rejects its caller and retains both the dirty value and ownership until a successful retry.
  `src/owner-lock.test.ts` covers ownership and takeover; `src/fs.test.ts` also races real processes over shared updates and scheduled claims.
  `atomicWriteTextSync` also preserves private permissions when task ownership replaces `task-claims.json`.
  `src/json.ts` also holds `Parsed<T>`, the `{ ok }` or refusal every parser returns, and `BASE64`, which the socket's parsers and the domain parsers share.
  `src/paths.ts` names these files beside the access token, the old `projects.json` an older version kept the workspaces in (`oldWorkspacesFile`), and, under the data directory, the settings sync's repository (`settingsSyncRepo`).
  `src/json.ts` also composes guards of whole shapes (`fields`, `tagged`, `arrayOf`, `nullable`), which `decoder` turns into decoders.
