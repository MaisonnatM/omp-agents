# HTTP API: pull requests

A `body` change carries the description and its `original` text, each up to `MAX_PULL_REQUEST_BODY` (65536 characters), and `allowEmpty: true` when clearing the description is intentional.
It refuses a failed read, a description that no longer matches `original`, or a blank replacement without that explicit permission, and preserves the checked original before writing.
The description remains a literal `-f body=…` REST field, preserving whitespace.
These preflight comparisons detect edits observed before the write; GitHub does not provide an atomic description compare-and-swap through this path.

GitHub's GraphQL has no `viewerCanComment` on a pull request, so its `canComment` is true unless the repository is archived, or the conversation is locked and the viewer's `viewerPermission` is below `WRITE`, as GitHub lets only people who can write comment on a locked conversation.
Its `byViewer` is `viewerDidAuthor`, since GitHub refuses an approval or a change request from the pull request's author.
Every mutation goes through `ghMutation` in `src/github.ts`, which throws GitHub's errors even when its answer carries `data`, since a refused mutation answers its field as `null` beside them.
A merge is no change of its own: it goes through `PUT /api/merge-queue`, whose `MergeQueue` runs GraphQL's `mergePullRequest` with `expectedHeadOid` the commit the confirmation showed, so GitHub refuses the merge once the branch moved past it.

## Rebase

`rebasePullRequest` in `src/pull-request-rebase.ts` refuses a `cwd` whose `origin` is another repository and a pull request whose branch is in a fork.
It runs one rebase per repository at a time, in a `SerialLane` keyed by the repository's common git directory and dropped once no rebase runs or waits there, so a bulk run or two clicks never rebase the same repository at once; a rebase that finds the lane busy says `waiting` first.
The rebase always runs in a detached worktree of its own under the temporary directory, which it removes after, with its registration.
A local branch with commits `origin/<head>` lacks is refused, so the push never drops work.
After the push, a branch no worktree holds moves with `update-ref`; a worktree that holds it moves with `git reset --keep` only when it is still on the expected commit with no changes to tracked files and no merge, cherry-pick, or revert under way, and otherwise stays put.
The rebase is `git rebase --fork-point origin/<base>`, so a branch stacked on one that was just rebased replays only its own commits, without update-refs, autostash, an editor, or a prompt.
A rebase that stops on conflicts lists the unmerged files and aborts, so no branch moves; one that fails otherwise aborts and ends with git's error.
The push is `git push --force-with-lease=refs/heads/<head>:<fetched commit> origin HEAD:refs/heads/<head>` with hooks on, so the repository's pre-push hook runs its checks, through `run` with `child: true`, which leaves out the `PORT` and `OMP_AGENTS_PARENT` that `childEnv` keeps from the server's children.
A failed hook or a branch that moved on `origin` since the fetch ends with the last lines git wrote, the hook's output among them, and puts the worktree that has the branch back where it was; after a push from a worktree of its own, a local branch moves to the pushed commit.
Fetching, adding the worktree, and rebasing each stop after two minutes, and the push after 20; the route lifts Bun's 10-second idle timeout for the request with `server.timeout(req, 0)`, so the page reads the stream until its last line.

## GitHub quota

The reads the dashboard makes on its own go through `ghPolledGraphql` in `src/github.ts`: the pull request list of `GET /api/pull-requests`, which the page polls every minute and the notices check, the stack of `GET /api/pull-request/stack`, every open pull request of the repository, which a session's header and **PRs** sidebar read again as the session works, and the merge cleanup's look at the live sessions' pull requests.
They share the user's `gh` token, and its 5000 GraphQL points an hour, with every agent's `gh` calls, so `githubQuota`, a `GithubQuota` from `src/github-quota.ts`, reads `gh api rate_limit`, which costs no points, at most every 30 seconds, before `GitHubAccess` sees the call.
Every `gh api` call of `ghGraphql`, `ghRest`, `ghRestWrite`, and `ghRestPost` waits for one of 4 shared slots, so a burst of reads does not fork a `gh` process per read.
While fewer than `GRAPHQL_RESERVE` (1000) points are left, those reads ask GitHub nothing until the quota's `reset`, and throw `GithubQuotaPaused` with `GitHub quota low until HH:MM` in the server's local time.
`GitHubAccess` still pauses every GraphQL call, these and the user's, once GitHub reports the budget spent, and a refusal leaves `remaining` under the reserve, so the gate needs no refusal handling of its own.
`loadPullRequests` throws either error for the whole list rather than answering a repository with an error, so the page keeps the list it has and shows it as **Cannot refresh pull requests:**, as for any failed refresh, and the merge cleanup skips a look either error stops without logging it.
Everything a click asks for, a pull request's details, files, pickers, and title, each change and its mutations, and the merge queue's reads for a merge the user queued, runs through `ghGraphql`, below the reserve too, until `GitHubAccess` finds the budget spent.
GitHub bills a nested connection for every node its parents may return, so the list's query costs 5 points a call: asking each of a search's 100 threads for its first comment made it 125, which at one poll a minute spent the hour's budget down to the reserve on its own.
The list reads a thread's starter once instead, at a point for each 100 new open threads; check a query's cost with `rateLimit(dryRun: true) { cost }` before polling it.

## Media and favicons

`githubMediaUrl` in `src/shared/github.ts` holds the allowlist of hosts `GET /api/github-media` reads, and the page loads every such image or video written on GitHub through this route, so the page's CSP allows only GitHub's avatars directly.
It reads `gh auth token --hostname github.com` only for a `github.com` hop, at most once a minute, checks each of at most five redirects before fetching it, and never sends that token to a CDN.
Only image and video content types pass, up to 20 MiB streamed under one 15-second deadline, with a five-minute private cache bounded to 32 entries and 40 MiB.
Upstream cookies and headers do not pass through; responses have `nosniff` and a sandbox CSP.
A `github.com` upload may redirect once into GitHub's signed upload bucket, `github-production-user-asset-6210df.s3.amazonaws.com`, which gets no token and which no other hop or request may reach.

`GET /api/favicon?host=<host name>` reads a site's icon through `src/favicon.ts` for the Overview tab's Sources section and the link preview card, so the page's CSP keeps refusing outside images.
It asks `https://<host>/favicon.ico`, then the first icon the home page's `<link rel="icon">` names, through `src/public-fetch.ts`, over HTTPS without ports or credentials.
It refuses IP literals, single-label and local names, and any host or redirect hop whose DNS answers hold a loopback, private, link-local, or multicast address, so a page cannot steer it at this computer or its network.
