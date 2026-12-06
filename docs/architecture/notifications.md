# Notifications

The Slack check, `waitingOnYou` in `src/slack-messages.ts`, calls Slack's Web API with omp's Slack MCP sign-in through `integrationFetch("slack")`, since the MCP server's search answers in Markdown and Slack's `search.messages` needs a scope the sign-in lacks.
A credits run, a provider's stretch of billing-cap errors, counts each cap after the first, and the provider's next request that worked ends it; another error, such as a per-minute throttle or a rate limit, neither starts nor ends a run.
A notice's id names what it is about, so it is a new notice when that changes, even after the user cleared the last one: `omp:<latest>`, `model:<provider>/<from>><to>`, `dashboard:<running commit>`, `pull-request:<owner>/<repo>#<number>:<move>`, `slack:<channel>:<ts>` of the newest message, `plan:<provider>/<account>:<limit id>`, `credits:<provider>`, `stopped:<session ids>`, sorted and joined with commas, `routine-health:<routine id>@<run>:<why>` for each run it lists, joined with commas, `rebase-stopped:<owner>/<repo>#<number>:<head>:<base>` with the commits the rebase stopped on, `private-deleting:<session id>:<deletion time>`, `set-aside:<file>:<time>`, or `project-done:<project id>`.
The dashboard notice names the running commit rather than origin's, so new commits raise its count instead of toasting again, and only a restart onto another commit makes a new one.
A stopped notice that only lists fewer sessions than the one it replaces takes that one's seen, read, and cleared marks (`#carryStoppedMarks`), so a session that runs again does not toast the rest again, while a session that stops makes news.
A plan notice's id leaves out the reset time, which a provider may report a little differently on each run, and a credits notice's leaves out its first failure, which moves once that failure is older than the day the check reads; the window's reset or a request that works ends the notice, and the next time it comes after its marks lapse is news.
A Slack notice dates from its message, and a credits notice from the first failure the check reads.
A pull request notice dates from the check that found it, since the pull request's last update on GitHub may predate the move, except on its repository's first answer since startup, which dates each from that update, so a workspace found later or a repository GitHub answers again does not bring old pull requests as news.
The marks of a notice the checks stop finding last ten minutes, so a pull request whose checks run again, which leaves **Ready to merge** for a moment, keeps its marks, and one that comes back later is news again.
Each notice carries its scope when its check finds it, its kind or a pull request's `owner/repo`, and a check answers for the scopes it looked at, never by reading ids back.
`notices.json` keeps each marked notice's scope under `scopes`, so a restarted server forgets the marks of a notice that is gone from an answered scope; a mark from a file without `scopes` stays until its notice is found again.
No check follows its success, unlike omp's and a model's: the server restarts and checks at startup, and a fetch run now would still hold `.git`'s lock when that check fetches.

## Session notifications

`useAttention` in `web/use-attention.ts`, over the pure rules in `web/attention.ts`, counts the live sessions that need you for the desktop's badge.
Each session raises at most one alert at a time, for what it waits on: its oldest open question, else a wait with no question relayed, else its unread turn.
A question, by its request id, or an unread turn, by its time, that the page has not heard raises its alert while **Settings › Preferences › Notifications** is on, and stays heard while the session lives, so a question a reconnect replays raises none again.
