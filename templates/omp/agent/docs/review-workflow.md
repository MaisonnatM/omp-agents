# Reviews and pull request descriptions

## Thermonuclear review

When the user invokes `thermo-nuclear-code-quality-review`, asks for a thermonuclear review, or requests a deep code quality audit, spawn `task` with `agent: "thermonuclear-reviewer"`; it is read-only, so it runs without `isolated` in the session's checkout.
Its `model: "@plan"` frontmatter follows `modelRoles.plan` and that role's fallback chain on any provider.
Pass the review scope, the user arguments, and, in `/ship`, the contract's `done_when` list from `ship_stage`, then relay the findings verbatim.
Run the skill through this agent, not in the session model.
Apply the findings, commit and push, then add its checkbox as [Review checkboxes](#review-checkboxes) says.

## When a pull request needs the review

A pull request needs the thermonuclear review when its repository commits no `.omp/review-paths`, or when any file it changes matches a glob listed there.
The file lists one glob per line, matched against repository-relative paths; `#` starts a comment and blank lines are ignored.
When the file exists and the pull request touches none of its globs, skip the review and the Thermonuclear stage, and say so in one line of the report.
The ship extension reads the file from the checkout and the changed files from GitHub, and asks for the checkbox only when the review applies; it asks for it whenever GitHub lists fewer files than the pull request changes.
A pull request that changes a file judging it always needs the review and never takes the fast path: `.omp/land.json`, `.omp/ci-local.json`, `.omp/proof-paths`, a script the commands of the first two run, or a file a glob of `.omp/proof-paths` matches, in the same format.
Ship and `land` refuse a branch that changes such a file together with code, so a change to the checks lands on a branch of its own, and refuse a fix whose later commit changes the test its contract's test_first approved.

## Interface review

A pull request needs the interface review only when its repository commits `.omp/ui-paths` and a file it changes matches a glob listed there; a repository without the file never needs it.
`.omp/ui-paths` has the same format as `.omp/review-paths`, and the ship extension also asks for the checkbox whenever GitHub lists fewer files than the pull request changes.
A linked worktree missing one of these files reads its main checkout's, so a repository you do not want to carry your setup can keep them uncommitted in the main checkout, listed in `.git/info/exclude`.
When both reviews apply, the `/ship` Interface review stage runs `interface-reviewer` and `thermonuclear-reviewer` in one `task` call on the same PR head: one judges the UI against the app's design system and the other the code's quality, so neither waits for the other.
Apply both reviews' findings in one fresh agent, so a file both touch changes once.
The code quality review has not seen the interface fixes, so once they are pushed, the Thermonuclear stage runs `thermonuclear-reviewer` again on the diff of those fix commits alone, unless they changed only copy, design tokens, or styles.
Spawn `task` with `agent: "interface-reviewer"` and `pr <N>` as the assignment, plus, in `/ship`, the contract's `done_when` list from `ship_stage`; it is read-only and runs the user's `interface-review` skill in full mode, which hands off to `better-interface` and the `better-*` skills.
It then checks the change against the app's own design system, which it reads from the repository: the shared component library, design tokens, component variants, icon library, written conventions, and sibling screens.
It flags a raw element where a shared component exists, a component that duplicates one, a shared component used against its siblings' pattern, hard-coded values where a token exists, and layout, state, or copy that departs from sibling screens, each citing the component, token, or sibling it should match.
It also lists, under **New patterns**, each kind of UI the change presents in a new way where the app has one established way, such as a list shown as cards in an app whose lists are all tables, even when the PR justifies it.
When a read fails, the agent names the missing skill and stops without reviewing.
Apply the findings in a fresh agent, commit and push, then add its checkbox as [Review checkboxes](#review-checkboxes) says.

## Reviewer replies

`thermonuclear-reviewer`, `interface-reviewer`, and `design-critic` reply in one shape, with no preamble.
First comes one line per criterion, `BLOCKING <criterion>: <one-line reason>` or `APPROVE <criterion>: <one-line reason>`, judged against the `done_when` list the assignment passes, or against the request when it passes none.
Then come at most 5 bullets of other findings, each tagged `BLOCKING` or `NIT`; `thermonuclear-reviewer` and `interface-reviewer` keep at most 3 `NIT` bullets.
Each reviewer's skill still decides what counts as a finding and how severe it is; the shape replaces only the report format.
Resolve every `BLOCKING` line and bullet before the stage moves on, and say which `NIT` bullets you left and why.

## Stalled review and fix agents

A reviewer or fixer agent that has run 20 minutes without a finished result gets one look: read `agent://<id>` for its progress, or `history://<id>` for its transcript, never the newest file under `~/.omp/agent/sessions/`, which is your own session.
When that look shows no edit and no new tool call in the last 10 minutes, stop it with a `write` to `proc://<id>/kill` rather than waiting longer; a provider error can leave it hung for hours.
Then start one fresh agent with the same assignment, or do the work yourself when it is small, and say in the report that the first agent stalled.
Once fixes land, from any agent or your own, check each finding against the diff and name any finding left unapplied; a fix that went to another checkout counts as unapplied.

## Review checkboxes

A review earns its PR checkbox however it ran: in `/ship`, through its reviewer agent, or with its skill invoked directly.
When the reviewed change has a PR, add the checkbox once the review's fixes are committed and pushed: `- [x] Thermo-nuclear code quality review` for the thermonuclear review, `- [x] Interface review` for the interface review.
A review that was only run, not applied, does not earn the checkbox.
Read the current description with `pr_description({repo:"<owner>/<repo>", pr:<N>, change:{kind:"read"}})`, then update it with the same tool's `append` or `replace-text` change without overwriting other content.
If the checkbox already exists, leave it unchanged.
Append it under an existing checklist; otherwise add a `## Checks` section before any `<!-- CURSOR_SUMMARY -->` Bugbot block, or at the end when there is no such block.

## Proof boxes

A repository's PR template can declare `- [ ] Browser proof`.
The ship extension blocks `gh pr ready` while the PR body has that box unchecked and the interface review applies, that is, the repository commits `.omp/ui-paths` and a changed file matches it.
It checks the box, not a screenshot: do what the box and the repository's instructions ask, such as attaching a screenshot as [PR screenshots](#pr-screenshots) describes, then change it to `- [x] Browser proof`.
When the interface review does not apply, the box does not block, and you may delete the line.
Edit the box with `pr_description`'s `replace-text` change, using the exact unchecked line as `oldText` and its checked line as `newText`, keeping the rest of the description.

## PR description layout

Use bullets or an aligned `text` code block for comparisons, rather than markdown pipe tables.
GitHub renders a PR description's table with `display: block; width: max-content`, so it shrink-wraps narrower than surrounding prose and code blocks.
For before-and-after evidence, use this bullet shape: `**Before:** ... **After:** ...`.

## PR screenshots

Attach screenshots and videos with `gh pr edit <N> --attach './shot.png#Alt text'` alone (`gh` v2.99.0 or later); `gh pr create --draft` and `gh pr comment` take the same flag.
It uploads to `github.com/user-attachments/assets/…`, which keeps the repository's visibility, and appends the image to the body.
Never pass `--body`, `--body-file`, `-b`, or `-F` to `gh pr edit`: the pr-description guard refuses every such command. To place or caption the appended image, read the body with `pr_description` and move its `user-attachments` URL with a `replace-text` change.
When the cwd is not the PR's repository, pass `-R owner/repo`, or `gh` looks for the PR in the cwd's repository.
Never commit images to an assets branch or link Linear upload URLs, which expire after five minutes.
For a sized or side-by-side layout, attach first, then use `pr_description` to put the appended `user-attachments` URLs into `<img>` tags and remove the appended lines.
A screenshot in the PR shows the UI as of one commit: after every push that changes a screen it shows, retake it in the same state and replace its `user-attachments` URL before you report the push.
