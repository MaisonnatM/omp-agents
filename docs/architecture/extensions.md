# Extensions library

The dashboard does not parse portable plugin formats, resolve semver, unpack registry archives, execute package entrypoints for inspection, or write native registries itself.
A top-level raw-registry guard refuses a marketplace mutation when omp would silently treat malformed JSON as an empty registry.
Native errors and discovery warnings remain visible.

## HTTP API

All routes share the existing authenticated settings endpoints and workspace validation in `src/server/routes.ts`.
`cwd` absent means **All**, never the server's working directory; a supplied directory must be a known workspace.

An operation is working, needs-approval, done, or failed.
The native installer receives `yes: false` and its script confirmation callback waits on a random token bound to the operation and workspace, with exact package/version/files shown.
Decline or ten minutes without an answer resolves false; a stale token is refused.
Terminal jobs expire after one hour and server restart forgets them; no credentials or catalog answers are persisted by the dashboard.
The queue prevents two dashboard native mutations racing a registry, including while an approval waits.
It is not a cross-process lock on an independently running omp CLI.
Package mutations pass a structured kind, ID, and scope directly to the native manager; they never rediscover the library first.
All dashboard writes of `config.yml`, including model routing, provider switches, registry URLs, terminal-session sharing, and raw file edits, share `configWrites` from `src/omp/config.ts`.

## Discovery and ownership

`src/omp/scoped-discovery.ts` serializes native discovery reads while binding the selected workspace's read-only settings, because the native provider registry uses a process-wide settings binding.
The files, prompts, project-trust inspection, MCP discovery, and Extensions readers share that binding boundary.
Discovery readers for the composer share this lane too, so a full Extensions preview can delay completion requests until its native reads finish.
No package operation bypasses project-trust admission or sends a reload RPC.

See [Extensions usage](../usage/extensions.md) and the [operation queue decision](../decisions/2026-11-02-serialize-extension-changes-and-bound-script-approvals.md).
