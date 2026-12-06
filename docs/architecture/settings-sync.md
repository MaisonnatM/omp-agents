# Settings sync

The stores are the source control settings, the preferences, the workspace list, the routines, and the projects, each a `SyncStore` that `syncStores` builds over the server's own file.
`thisMachine` names this machine: an id that `machine.json` beside the access token keeps, made on first use since a Mac's name can change, and its host name.
On the way in, a `runsOn` naming this machine becomes `machine: null`, which runs here, and any other machine stays in `machine`, where `runsHere` in `src/routines.ts` keeps it from running.
The store writes `routines.json` in its own order with new routines last, each keeping the runs and `scheduledAt` this machine had.
A project's sessions and log stay on the machine, since they name its sessions.

The machine keeps a bare repository, `settings-sync.git` in the data directory, and runs every git command with `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`, and, unless you set your own, `GIT_SSH_COMMAND="ssh -o BatchMode=yes"`, so git uses the machine's keys and credential helper and fails rather than prompt.
`SyncRepo` in `src/sync-repo.ts` wraps those commands: it points `origin` at the remote, fetches the branch with `fetch.fsckObjects` on, so git refuses a tree that names `..` or `.git`, reads a commit's text files, builds a commit from a parent and a set of changes with `git fast-import`, and pushes without force.
`plainPath` leaves out any path that fast-import would need quoted, or that has an empty, `.`, or `..` segment, so the plan never names a file outside its item's directory.
`applyLocal` checks again where each file of a tree lands, and fails the sync on a path that resolves outside the tree, since a remote is someone else's to write.
A ref under `refs/omp-agents/base/`, keyed by a hash of the remote and the branch, holds the commit this machine last applied, so changing either starts again from no base.
A sync runs one at a time, in these steps.
1. Fetch the branch; a branch the remote does not have yet, or no longer has, counts as an empty remote with no base.
   An entry both sides hold merges the same way, an entry one side added stays, and an entry one side deleted goes, unless the other side changed it, which conflicts.
   The order follows the side that reordered the entries all three versions hold, with each entry the other side added placed after the entry before it there; two different reorders conflict.
   A chosen side settles every conflict inside the file in its favor.
4. Any conflict ends the sync with a `conflict` outcome, before anything is written on either side.
5. Each store's planned value goes through its store's `parse`, which fails the sync on one it does not take, again before anything is written, and otherwise gives the form the store keeps; that form goes to whichever side lacks it, so one sync leaves both sides equal.
6. When this machine has changes, commit them on top of the remote's head and push as a fast-forward; a push that loses a race fails the sync, and the next one merges again.
7. Write the remote's changes here: files through `atomicWriteText`, executable or not as the remote has them, with deleted files' emptied directories removed up to the tree, and stores through their `write`, which tells the pages that show a list it changed.
   A store edited here after step 2 merges with the incoming value against what step 2 read, keeping this machine's side of any conflict, so the edit survives the sync and goes out with the next one.

Pushing before writing here means a sync that stops after the push leaves this machine's files as the next sync's merge expects, so it converges.
A path the plan did not consider, one of an item that is off, a skipped file, or a path a newer version syncs, keeps its remote version, since the commit changes only the paths the plan names.
A sync with nothing changed on either side writes nothing and makes no commit.

Paths under the home directory travel as `~`: `portableText` rewrites the home directory in text files on their way to the remote, and the source control and workspace stores map each directory with `portablePath` and `localPath`.
A text file arrives with its `~` form as written, so the comparison on the next sync, which normalizes this machine's text again, sees no change.
