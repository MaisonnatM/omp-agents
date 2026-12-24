---
name: ship
description: Use whenever work will produce a PR, even without "/ship": a fix, feature, or refactor, a "work on it" ticket, a late "open a draft PR" request, or a rebase, CI, or review-comment follow-up. Runs grill, plan, draft PR, reviews, and live review to merge-ready.
metadata:
  tags: workflow
---

# Ship

Own the workflow for the change this session ships: the Linear issue the user named, or the work they asked for when they named none.
At every transition call `ship_stage`, including when you start a rebase, fix review comments, or fix CI.
The session's ship widget and status show the stage and PR needs.
`ship_stage` with no arguments refreshes the current state.
Read it FIRST on each invocation; resume from the recorded stage and the actual Linear, git, and GitHub state rather than repeating completed work.
Each `ship_stage` read ends with `Next:`, the current stage's full instructions; follow them, since this skill gives only the overview.
If no workflow exists, call `ship_stage({stage:"ticket"})`.
Report the current stage at every stopping point.
Keep this session available after the PR goes live so `/ship` can resume when new review feedback or conflicts arrive.

```mermaid
flowchart TD
  ticket["1. Ticket"] --> plan["2. Plan<br/>grill, arena, critic"]
  plan --> implement["3. Implement<br/>logic review"]
  implement --> draft["4. Draft PR"]
  draft --> ui["5. Interface review<br/>if .omp/ui-paths matches"]
  ui --> tn["6. Thermonuclear<br/>unless .omp/review-paths skips it"]
  tn --> ready["7. Put live for review<br/>ready gate, gh pr ready"]
  ready --> live["8. Live review"]
  subgraph review[" "]
    direction LR
    live["8. Live review"] -->|"conflicts, comments, red CI"| work["Rebase, reply to reviewers, fix comments, fix CI"]
    work -->|push| live
  end
  live -->|"merge on request"| merged["Merged"]
```

1. **Ticket.** Link the Linear issue the work belongs to, if any, and pick the branch and worktree.
2. **Plan.** Grill the user, plan the approaches in an arena, have a blind critic and the plan review check the chosen one, and record its contract.
   In the contract, cover the work with globs, such as `src/orders/**`, and list a test the repository already has only with a constraint `test-change: <why its expected result changes>`. When the work grows past those files, record the contract again before `draft_pr`.
3. **Implement.** Delegate the code, then run the duplication, comment, pattern, and logic passes and the checks.
   Run the checks in a bash call of their own, never beside another tool call: chain them with `&&`, put `set -o pipefail` before a pipe and `set -e` before a `;`, and keep `||` and `&` off that line. Run them again after your last edit, read their result, and record the stage in your next response: ship refuses a `ship_stage` call sent together with its check, or while that check still runs in the background.
4. **Draft PR.** Push and open a draft PR; ship comments `bugbot run` on it where Cursor's app runs.
5. **Interface review.** Run when `.omp/ui-paths` matches a changed file.
6. **Thermonuclear.** Run unless `.omp/review-paths` matches no changed file; a small change skips both reviews on the fast path.
7. **Put live for review.** Record the ready gate's checks with `ship_stage({output: {ready_gate: {checks: [...]}}})` and read its answer, then run `gh pr ready` in your next response, which the user approves: ship blocks it in the same response, and a `live` call on a draft does not save those checks. Fix a bot thread or Bugbot finding that blocks either one on the draft without recording `fix_comments`: live work is recorded only once the PR is live, and ship refuses it on a draft.
8. **Live review.** Rebase, reply to people, fix bot comments, and fix CI, in counted rounds, until merge-ready.

Do not create a second Linear issue, branch, PR, Linear link, or Slack post on a resumed run.
A blocked or failed stage stays visible; report the specific blocker.
Your final reply follows the final-answer format: bold answer first, then only the closing lines that have content.

## Autopilot

When the user asks to ship without a prompt per step, such as "ship autopilot", "ship it all", or "review, fix, put live and merge", call `ship_stage({autopilot: true})` once; "stop autopilot" calls it with `false`.
Every `ship_stage` read then gives the autopilot's next step in place of the usual one, and the cases that still stop it.

## When ship starts

When a pull request is requested later and no ship workflow exists yet, start ship then; it grills the choices the code made and resumes at the right stage.
When the user says "no ship", call `ship_stage({stop: true})` and finish the work without the workflow.
Subagents never open pull requests; the parent session's ship workflow does.
A request that only reads, answers, or prototypes does not start ship, and neither does work in a repository that merges locally without pull requests, such as one with `.omp/land.json`.
Before opening or adopting a PR, or rebasing a branch, read `~/.omp/agent/docs/git-workflow.md`; before marking a PR ready, merging one, or writing its description, read `~/.omp/agent/docs/review-workflow.md`.
When a gate blocks a merge, make the fastest path that keeps the checks honest the first option you offer.

## Before any pull request

When your work is done and the next step is opening, pushing, or proposing a pull request, decide whether it needs a code-quality review; in a `/ship` session, ship's stages do this.
It does when the repository commits no `.omp/review-paths`, or when any file the pull request changes matches a glob listed there (one glob per line, repository-relative; `#` starts a comment).
Otherwise skip the review and say so in one line of the report, such as "No thermonuclear review: no changed file matches `.omp/review-paths`."
Run the review, and write or update tests for the change, only once the user has approved the direction: by saying so, or by asking to merge, to mark the PR ready, or to ship.
While they are still shaping it, through a prototype, a live preview, or rounds of design tweaks, a commit or a push to a draft PR triggers neither; prove each round with a smoke run on the real surface instead. Running the existing checks, and fixing a test the change broke, stays allowed.
Until then, end each report with "Tests and thermonuclear review wait for your go on the direction." and offer "Direction approved: add tests and run the thermonuclear review" among the suggested prompts.
When a changed file also matches `.omp/ui-paths`, the interface review runs too, before the thermonuclear one: say "Tests, interface and thermonuclear reviews wait for your go on the direction." and offer "Direction approved: add tests and run the interface and thermonuclear reviews" instead.

Once the direction is approved, run the review even for a small change; in a `/ship` session, the Interface review and Thermonuclear stages run it. Otherwise:

1. Run `git status --short` and commit the finished work: the reviewers read the branch's committed diff against its base (`main` by default) themselves.
2. When a changed file matches `.omp/ui-paths`, first spawn `task` with `agent: "interface-reviewer"` on the PR, apply its findings, and add `- [x] Interface review` as `~/.omp/agent/docs/review-workflow.md` says.
   Then spawn one `task` with `agent: "thermonuclear-reviewer"`, passing the scope `<base>...HEAD` and the checkout's absolute path, as `~/.omp/agent/docs/review-workflow.md` says; it reads each file's diff through `pr-diff.py` itself. Do not run the rubric yourself or override its model.
3. Apply every finding that keeps behavior the same and stays inside the change's scope; skip one only with a one-line reason.
4. Re-run the checks and smoke run that proved the change, then open or update the PR.
5. Only then say the PR is ready, naming what the review changed and any finding you skipped and why.

The review subagent itself never triggers this section.
