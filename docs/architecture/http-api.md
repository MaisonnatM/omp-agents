# HTTP API

This file holds the rules every endpoint follows and the design reasons behind the settings, storage, and memory endpoints; [How omp-agents works](../architecture.md) lists the files for the other endpoints.

## Settings

`GET /api/settings` loads omp's settings with omp's own read-only loader (`Settings.loadReadOnly` in `pi-coding-agent/src/config/settings.ts`), the same way a session that starts in that directory would, and applies omp's rule for which roles use the `default` chain (`expandDefaultRetryFallbackChains`).
`workflows` lists, by name, the skills whose frontmatter, as omp's discovery parsed it, names `workflow` in `metadata.tags`, a comma- or space-separated string (`workflowsOf` in `src/omp/workflows.ts`).
The tag sits under `metadata` because omp's plugin loader (`validateAgentSkillFrontmatter` in `pi-coding-agent/src/discovery/agent-plugin-format.ts`) refuses a top-level key other than `name`, `description`, `license`, `allowed-tools`, `metadata`, and `compatibility`, and a `metadata` value that is not a string.
Settings that change only how omp's terminal draws are left out: those under `tui.`, `statusLine.`, `display.`, `theme.`, `composer.`, and `terminal.`, `symbolPreset`, `colorBlindMode`, and those omp's panel shows only for an image protocol, native rendering, or vim mode.
A credential's value never leaves the server: its `user` and `workspace` are `true` when set, and it carries no default.
Without `cwd`, agent discovery runs from `/` and filters project definitions, avoiding the home directory's project agents and config; this is a user-only preview, not a running session's extension context.

Edits to omp's settings go through `PUT /api/settings/routing`, `/model-profiles`, `/agent`, and `/file`, each taking the same `?cwd=`:

- Routing and agent writes go through omp's own write path, the one `omp config set` uses: `Settings.loadIsolated`, the setting's `set` or `setEntry`, and `flush`.
  omp re-reads `config.yml` under its lock and writes back only the paths that changed.
  If omp cannot load `config.yml`, the write is refused, because omp would move the broken file aside before it writes; `save` and `apply` of a model profile are refused the same way.
  A selector that the config already names passes as it is, so keeping an entry never blocks a save.
- A model profile is `active` while the user's `config.yml` holds the same three settings (`modelRoles`, `retry.fallbackChains`, `modelProviderOrder`) in any key order, so nothing records which profile was applied last.
- `PUT /api/settings/agent` carries `expected`, the `user` value the page showed, `null` when unset; when `config.yml` holds another value, the server answers 409 with `conflict: true` and writes nothing.
- `PUT /api/settings/file` writes only a path that discovery finds again for that `cwd`, never one the page invents, and only when `baseHash` matches the file's current hash, or `null` for a missing file; otherwise it answers 409 with `conflict: true`.
  The server resolves symlinks, writes a temporary file beside the real file with its mode, and renames it over the real file, so a symlinked file stays a link and a crash cannot leave a truncated file.
  Saves run one at a time, so two saves of the same file cannot both pass the hash check.

## Storage

`src/server/package-caches.ts` runs `uv cache prune --force`, `pnpm store prune`, and `bun pm cache rm` for each tool on `PATH`, and answers each cache's size before and after with its error.
`--force` skips uv's cache lock, which every running `uvx` process holds for its whole life; before the prune, the uv entries any process has open, per `lsof`, are hard-linked into `.uv-cache-keep` beside the cache and moved back afterwards.
When `lsof` answers nothing or fails, uv's cache is left unpruned with an error rather than pruned blind.
`src/server/storage-routes.ts` disables the idle timeout for long storage requests and never kills a running cleanup when the page stops requesting steps.
Rule changes reuse `PUT /api/settings/agent` with the user value the row showed as `expected`; no separate settings writer exists.
No daily native cleanup or dashboard-triggered automatic compression is added.

## Every endpoint

Every response from these endpoints but an image is JSON.
An error is `{ error, conflict? }` with the HTTP status.
Any other `/api/` path answers a JSON 404.
The page reports a response that is not JSON with its status and text.
Every endpoint needs the access token as `Authorization: Bearer <token>`, and the routes that an image, a video, or a frame loads also take the media key as `?key=`; see [SECURITY.md](../../SECURITY.md).
A routine's webhook, `POST /api/routines/<id>/hook/<token>`, and `POST /api/program-status` are the exceptions: the webhook takes the routine's webhook token in its path instead, and answers only at the loopback address; see [Routines](routines.md#webhooks).
