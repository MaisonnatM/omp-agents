# HTTP API: models, skills, and session starts

`GET /api/skills?cwd=<directory>` leaves out a skill whose frontmatter `name` holds whitespace, such as `Poteto Mode`: omp reads a `/skill:` name up to the first space, so no prompt can invoke it.

An explicit task reserves one owner per canonical repository before checkout creation or omp spawn.
The identity comes from `taskId`, a pull-request `subject`, a pull request URL leading the prompt, or the argument of a leading `/ship`, `/review`, or `/fix-pr` (`taskIdentity` in `src/task-claims.ts`); a word elsewhere in the prompt, such as `#12` in prose, does not identify a task.
`LiveSessions.reserveTask` also matches a running session that predates claims through the pull requests its transcript names, with the same `pullRequestTask` identity.
Another start for that identity fails with the owning session link, dashboard port, and directory rather than spawning or steering it.
The failed `StartResult` also carries that session as `owner` (`TaskOwner`: its `~`-shortened directory, plus its instance id and name when this dashboard runs it, `here`, else the port of the dashboard that does), which a quick action's note on the page turns into **Open session** and **End it and start again** for a session here; the Board runner and scheduled sends read only `error`.
A start with `reachOwner`, which `parseNewSessionRequest` takes only with a pull request `subject`, goes to the session here that owns that pull request instead.
The starter's `ownersOf` lists the running session that `LiveSessions.taskOwner` finds for its identity, else the session that watches the pull request (`PullRequestWatches.watcherOf`) and the ended sessions whose `saved` identity is that pull request's, newest file first.
The dashboard's `startSession` sends the prompt to the first one through `reach`, resumed when it ended, as the starter's `followUp`, before the worktree checkout chain, which a resume's restored worktree waits on.
A resume failure is the start's error; a new session starts only when no session owns the pull request.
The page's **Fix CI and conflicts**, **Fix CI**, **Resolve conflicts**, and **Address comments**, whose `reachesOwner` is set in `src/pull-request-actions.ts`, start with it; a session another dashboard runs still fails the start with `owner`.
Set a distinct nonblank `taskId` only for intentional independent work; unrelated task identities remain concurrent.
Ownership is shared across dashboards, survives a dashboard restart while its keeper lives, and releases when the session ends or its launch fails.
PR review drafts use a separate review identity, so read-only review and implementation can coexist without admitting duplicate launches within either role.
One helper in `src/server/start.ts` owns the claim for `new` and `resume`: it reserves the identity, runs the launch, binds the claim to the spawned session's process and id, and releases it whenever the launch started no session; a server restart binds each reattached session again.

For an existing branch, the server runs omp in the worktree that has it checked out, or in the starting directory when that worktree is the directory's own (`git rev-parse --show-toplevel`); with no such worktree it runs `git worktree add <dir> <branch>`.
For a new branch, it runs `git check-ref-format --branch` and then `git worktree add -b <branch> <dir> <base>`.
A quick action that changes a pull request's branch sends a `work` branch: the pull request's head (`branch` in each action's rule).
The server treats it as an existing branch when a local branch has the name; otherwise `git ls-remote --exit-code --heads origin` decides: origin's branch is fetched and `git worktree add --track -b` follows it, and a name origin lacks starts from origin's default branch, fetched, with `--no-track`; a repository without origin starts from the main worktree's branch.
An origin that cannot be reached fails the start, so a pull request's branch never restarts from the default branch.
`<dir>` is `worktreeDir` in `src/shared/git.ts`, beside the main worktree.
The server refuses a `<dir>` that already exists, because `git worktree add -b` creates the branch before it checks the path.
A failed start makes the draft read the checkout again, so a branch that the start created shows as an existing one.
