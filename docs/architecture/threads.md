# Threads


A `start` of kind `thread` names a view and the omp entry id of a settled assistant reply in it.
`writeThreadFile` in `src/omp/sessions.ts` copies the parent file's entries from the root through that reply into a new session file, whose header names the parent in `parentSession`, as omp's `/branch` does; omp's `branch()` cannot do this, since it only branches at a user prompt.
The server then opens the copy with `DashboardSession.resume` and deletes it again if that fails, so a failed start never lists as a fork.
It never writes the parent file, so a thread starts on the latest reply and while the parent works, and it refuses private and read-only sessions as a fork does.
A started thread opens beside the pane that started it.

`Threads` in `src/server/threads.ts` keeps each `ThreadLink` (thread session id, parent session id, anchor entry id) in `threads.json` through `ThreadsFile`.
It broadcasts `{ t: "threads", list }`, one `ThreadSummary` per thread, which adds `replies`, the prompts after the copied history that `threadReplies` counts, cached per file modification time, and `lastActivityAt`, the thread's last message.
The page works out which threads run from the roster, with `shownThreads` in `web/threads.ts`, and groups them per reply with `threadsByReply` for the transcript's chips.
`withoutThreads` drops a thread from the sidebar while its parent is listed, and `SessionFiles.past` drops it from Past while its parent's file is; a thread whose parent is gone lists as any session.

