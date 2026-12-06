# Analytics

omp-stats owns omp's request history in `~/.omp/stats.db`, under omp's config root.
`src/omp/stats.ts` starts `statsLive()` on its first read, which the provider check (see [Notifications](notifications.md)) makes at startup, on its own thread in `src/omp/stats-ingest-worker.ts`, so parsing transcripts and writing the database never block the server; it syncs every session transcript, watches for changes, and resyncs every five minutes until the server stops the thread on shutdown, and the thread posts each sync status back for the Analytics page.

Claude Code requests come from assistant records with a real model and usage.
Repeated `message.id` records count once, with the last record's usage, because content blocks repeat the request while its output grows.
Synthetic replies and `cost-state` bookkeeping do not count.
Codex requests use `token_usage_record.payload.usage` once per `response_id`, with the latest preceding model from `turn_context` or `thread_settings_applied`.
The reader assumes an ordinary response record precedes its next valid `token_count` summary, with unrelated non-usage records allowed between them.
That summary consumes the pending record and advances the event cumulative total, but adds no request when its input, cached input, output, and per-request total match the record.
An unchanged cumulative summary also consumes the pending record, so a record-only compaction still counts and cannot suppress a later event-only request.
Duplicate response ids neither count again nor re-arm a consumed pair, and equal token values alone never deduplicate separate response records or growing event-only summaries.
Unpaired `event_msg` records with `payload.type: "token_count"` and non-null `info` count when `total_token_usage.total_tokens` grows, using `last_token_usage`.
The response records' `thread_token_usage` and the events' cumulative usage can start at different points and are never compared.
Codex input excludes cached and cache-written input, which count in their own buckets, and output already includes reasoning.
Claude Code subagent files count toward the session directory that holds them.
Codex subagents count toward `thread_spawn.parent_thread_id`, else the first session metadata's `parent_thread_id`, including guardian reviewers.
A Codex subagent without either parent id counts toward its own unlisted session.

The displayed cost is omp's API-equivalent list price, not the user's subscription bill.
Foreign requests use omp's bundled `pi-catalog` model prices at each request's timestamp, including long-context tiers and Claude's five-minute and one-hour cache writes.
An unknown model costs zero but still counts requests and tokens.

## Context sources

`src/omp/context-index.ts` keeps its own index, `context-sources.db` beside `stats.db`, and never writes omp-stats' database.
Its `meta` table keys the index by `INDEX_VERSION` and omp's version, so an attribution change or an omp update drops the index and the next sync reads every file again.
A sync walks omp's sessions directory and re-reads only the files whose size or modification time changed; a file it cannot read is recorded with no requests until it changes.
For each request, the assistant entry or `model_usage` entry whose usage carries input, `attributeTurns` in `src/context-sources.ts` splits the input, cache reads and writes included, by source.
It rebuilds the request's context with omp's `buildSessionContext` from the entry's parent, counts each message with omp's `Tokenizer` for the request's model, and credits it by role: a tool result to its tool, a `skill-prompt` custom message to its skill, a rule reminder to its rule, other custom messages and reminders to injections, and the rest to the conversation.
A subagent's `session_init` records its system prompt, which `splitSystemPrompt` splits into `<file path>` blocks, the skills and rules its lists name, each MCP server's tool routes, devices, and instructions, and the remaining `§` sections.
A main session's file records only a digest of its system prompt, so the request's input left after its measured messages is credited to the system prompt and tool definitions together; a subagent's residual is its tool definitions.
Measured tokens above the billed input scale down to it, so a request's sources always add up to its input, and a `model_usage` side request is one source named by its purpose.
A fork copies its parent's entries; omp-stats counts each copied request once, for the parent, so `attributeTurns` skips a fork's requests older than its header.
A report's totals match omp-stats' input tokens for the same files, cache reads and writes included, apart from requests either side has not synced yet.
