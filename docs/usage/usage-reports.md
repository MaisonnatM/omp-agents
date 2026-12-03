# Usage reports

The **Usage** group of [Settings](settings.md), last in its sidebar, holds three reports.

- **Analytics** shows request usage for the last 24 hours.
  Choose **Today**, **24h**, **7d**, **30d**, **90d**, or **All** to change the range; **Today** starts at local midnight.
  Each range's last result is cached in the app, so switching back, reopening the page, or reloading shows it while a fresh read runs.
  A failed refresh keeps the cached result and shows the error.
  Refreshes run only while **Analytics** is open, every five seconds during indexing and every 30 seconds otherwise.
  While a range with no cached result loads, the previous range's numbers remain visible but dimmed.
  It shows tokens, estimated cost, requests, cache hit rate, and a chart of token usage over time.
  The cost is omp's API-equivalent list price, not what your subscription bills.
  It counts requests recorded by omp, Claude Code, and Codex, including their subagents.
  Claude Code and Codex costs use omp's model catalog, and a model it does not know costs zero while its tokens still count.
  The chart stacks token usage by the provider that handled each request, with a fixed color and a legend entry for each provider.
  Hover or tap a time bucket to see its total and each provider's tokens, estimated cost, and requests.
  Focus the chart and use Left or Right to move between buckets; Escape closes the details.
  **View bucket data** shows the same numbers in a table, including empty buckets and requests that recorded no tokens.
  The **Today** and **24h** charts label local hours; daily charts label UTC dates.
  Models and workspaces that used tokens in the range are ordered by tokens, followed by the token split among main agents, subagents, and advisors, and by tool calls.
  Tool calls remain omp-only.
  The top 20 sessions include their subagents' usage; select a session to open it.
  omp keeps the usage of a session whose transcript you deleted, so it stays listed as **Deleted session**, without a link.
  It covers every session whatever workspace the header picks.
  omp indexes session files when you first open **Analytics** and updates the tab while indexing continues.
  New omp requests appear as omp syncs them, including requests from sessions started outside the dashboard.
  Claude Code and Codex transcripts refresh on each Analytics read.
  **Context sources**, below the usage, ranks what fills each request's input over the same range: instruction files such as `AGENTS.md`, skills, rules, MCP servers, system prompt sections, injected messages such as reminders, each tool's results, and the conversation itself.
  Each row shows the source, its kind, its average tokens per request that carried it, those requests, its total tokens, its estimated cost, and its share of input.
  Tokens count cache reads and writes as input, so the rows add up to the requests' input tokens.
  The cost splits each request's input, cache read, and cache write cost by each source's tokens, so a source sent mostly from cache costs less per token.
  Choose a workspace to narrow the report to its sessions and their subagents, and a session to see that session's top sources.
  A main session's transcript records neither its system prompt nor its tool definitions, so their tokens show together as **System prompt and tool definitions**, under **Not in transcript**; a subagent's transcript records its system prompt, so its files, skills, rules, and MCP servers show by name, and only **Tool definitions** stay unrecorded.
  Tokens come from omp's tokenizer for each model, or from OpenAI's o200k encoding for a model omp has none for.
  The report reads every session file once, then only the files that changed, and shows how far it has read while it catches up; after omp updates, it reads them all once more, since omp's new tokenizer may count differently.
- **Activity** shows how you use the dashboard over the last 30 days; choose **Today**, **24h**, **7d**, **30d**, **90d**, or **All** to change the range.
  It counts the pages and settings sections you open, the shortcuts and command menu commands you run, the changes you send, and clicks on a few controls that change nothing else, by name only, never what they show or what you typed.
  **Not used** lists every feature with no use in the range and when you last used it, or **Never**; features used once or twice follow.
  **Most used** lists the top 20 features, with how many days you used each and, for a command, how often you ran it by its keys and from the command menu.
  **Navigation** lists the 15 most common moves from one view to another and the time spent on each view.
  **Active time** charts the minutes you used the dashboard each day, up to five minutes between two uses, with a table of each day's active time, visits, and changes sent.
  Only the server that runs the unattended work keeps activity, in `activity.db` in its data directory; a browser under automation records nothing.
- **Resources** shows this Mac's memory pressure, load, memory in use, and swap, with a 24-hour chart that marks each Jetsam event, when macOS killed processes for memory.
  **What waits to start** lists the routine runs and scheduled sends held back by memory pressure or load, with why and how long each has waited.
  **Who holds memory** lists sessions, jobs, services, strays, and the dashboard, largest first, with **Stop** or **End session**; **What stops next** and **Automatic stops** follow.
  The sidebar's **Memory** row opens it.
