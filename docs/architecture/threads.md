# Threads

A `start` of kind `thread` names a view and the omp entry id of a settled assistant reply in it.
`writeThreadFile` in `src/omp/sessions.ts` copies the parent file's entries from the root through that reply into a new session file, whose header names the parent in `parentSession`, as omp's `/branch` does; omp's `branch()` cannot do this, since it only branches at a user prompt.
The server then opens the copy with `DashboardSession.resume` and deletes it again if that fails, so a failed start never lists as a fork.
