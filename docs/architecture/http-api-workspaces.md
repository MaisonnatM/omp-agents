# HTTP API: source control, sync, worktrees, and workspaces

A pull, from a source-control change or from the pull loop every five minutes, waits for the one under way, then runs `pullDefaultBranch` on each repository whose pulls are on.
It reads the default branch from `origin/HEAD`, fetches it, and moves the local branch only when it is behind `origin`'s with no commits of its own: through `merge --ff-only` in the worktree that has it checked out, skipped when that worktree has changes to tracked files or an omp-agents server there rolled back `origin`'s commit after it did not start (`heldBack` in `src/server/update-journal.ts`), else through `update-ref`.

## Worktree removal

Removal keeps the branch, and the preview refuses a dirty or locked checkout.
`moveOut` in `src/worktrees.ts` has `git worktree move` rename the checkout to `<path>.removing-<id>`, which also refuses a locked one, then deletes its registration under the common git directory, then its files with no time limit.
A deletion cut short, such as by a restart, so leaves only unregistered debris under that name: the original path stays free and the branch can be checked out again.
`git worktree remove` deleted the files first under a 30-second limit, which left a half-deleted directory at the original path when a large `node_modules` took longer.
The preview reads the status with executable-mode detection forced on, and refuses a checkout whose index hides changes with assume-unchanged or skip-worktree flags.
A missing directory is removed with `git worktree remove`, which drops only that registration.
`Worktrees.remove` logs each checkout it removes as `omp-agents: removed the worktree <path> for <who asked>`: `Settings › Worktrees`, `ended session <id>`, or `releasing branch <branch>`.
A start that creates a branch's worktree and registers its session excludes a removal, and so does a removal that has begun: a removal waits for the starts under way, reads the live and saved sessions once, then checks and removes each confirmed checkout in turn.
Starts that create no worktree, such as a resume, stay parallel and wait only while a removal runs.

`WorktreeOccupants` supplies named, located directories and unresolved repository scopes to `Worktrees`.
It protects each live session's default directory and reported worktree, plus each resident subagent's native default directory.
It also protects every path the tool calls of a live session or a resident subagent name in its transcript: a Bash `cwd`, a `path` argument, and the files an `edit` patch heads.
For a shell command it takes the worktree guard's walk, `located` in `templates/omp/agent/extensions/shell/commands.ts`: each directory a command runs in, such as the target of a `cd`, and each word rooted at `/` or the home directory.
So a session that works in another repository's checkout keeps that checkout while it runs, though its own directory is elsewhere.
Terminal idle and parked subagents remain resident. Dashboard subagents remain resident while running, including descendants whose parent already completed.
A subagent's missing or unreadable transcript, incomplete write, or malformed working-directory record adds an unresolved scope without dropping earlier known directories.
A live session's own transcript only adds paths: its default directory already protects it, so a missing or partial transcript widens nothing.
Changed transcripts are fingerprinted to distinguish appends from rewritten prefixes. A rewrite rereads the native header and working-directory records while retaining earlier protected paths.
A disconnected roster or surviving child's parent session switch retains earlier child evidence until a live roster confirms departure or the parent process leaves.
Known paths protect only their containing canonical checkout, including another repository. Unresolved scopes protect their repository, or every checkout when that repository cannot be identified.
A path under a folder the server cannot read, such as one macOS guards, counts where it is written, with its readable folders resolved.
The `occupied` blocker names the session and the shallowest path it uses in the checkout, and counts the others.
