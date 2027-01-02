---
name: design-workflow
description: The steps for any UI change, from a one-value tweak to a redesign, with the project's design guide and references before the first edit, a taste judge before the user sees an open visual ask, and a separate critic once the user approves the direction. Use before you build, restyle, or fix a screen, component, layout, or flow.
---

# Design workflow

Run these steps in order for every change to what a screen shows.
Each step ends on its output; start the next step only once you have it.
With variants, steps 1 to 3 run, then 5 and 6; once the user picks one, steps 4 to 6 run on the pick.
Every round runs step 5's screenshot check, and an open ask its taste judge; its critique runs once, when the user approves the direction.

## 1. Name the ask

Say in one sentence whether the request is structural or cosmetic.
Structural changes the layout, what the screen shows, the flow, or which component presents it.
Cosmetic changes one color, spacing, radius, or piece of copy on a layout that stays.
"Design", "UX", "UI", "rework", or "world class" with no named value means structural.
Say too whether it is open or settled.
Open leaves the look to you: a structural ask, a new section, an illustration, or a remark such as "cheap" or "not great" that names no fix.
Settled names the change, such as "move the button right" or a picked variant with its tweaks.
For an open ask, read `skill://framing` and check the base before step 2.

Output: the sentence, in your reply.

## 2. Gather references

Run `bun ~/.omp/agent/scripts/design-guide.ts show` and `read` the example images of the surface you change.
The guide holds this project's look, its own inspirations, and the screens the user accepted and rejected; each project has its own, so never carry one project's inspirations to another.
Name the rejections that cover this surface, and start from a structure none of them used.
When the project has none, write `.omp/design/guide.md` in its main checkout from its existing screens and decision records, with the sections Look, Inspirations, Reuse, and Rules from his verdicts, and show it to the user with your first round; keep it out of git when the repository keeps `.omp` out.

Before the first edit, write a reference note:

1. The app's own pattern: the shared components and sibling screens that already present this kind of UI, with their file paths, and how sibling callers use those components.
   The app's pattern wins unless the user asked for a redesign or the app has no pattern for this.
2. For an open ask, at least one reference you look at: an inspiration the guide names, opened with `screenshot.ts` or a design library such as Mobbin or Inspicado, or the sibling screen the user named as the model.
   When a library refuses or asks for payment, open the product's own site instead.
   Write three lines for it: `Reference:` its address and the image you read, `Borrow:` the structure you take, `Adapt:` what you change so it looks like this project.
   A copy of its colors, texture, or type is not an adaptation.

Output: the note, listing only sources you opened this session.

## 3. Build

- A structural ask with no picked variant: build 5 variants, each a different structure, such as a table, an inbox, a split view, or a timeline, each named after its structure.
  Two skins of one layout are one variant.
  Keep them rough: they settle the structure.
  Build each inside the real page with the app's shared components and data shaped like production.
  Follow [Variant rules](#variant-rules) for names, screenshots, and the switcher.
- A picked direction with several sections or screens: finish one of them first, to the quality you would ship, and show it alone.
  Build the others once the user accepts it.
- A look the user rejected twice: change direction instead of polishing.
  Say what the two shared, open a new reference, and start from another structure.
- A cosmetic ask, or a variant the user already picked: change the page in place.
- An image the change needs, such as a mascot, an illustration, or a hero picture: generate it with `python3 ~/.omp/agent/scripts/gen-image.py` (OpenAI or fal.ai, keys from the keychain; `--help` lists its options), writing into the git-ignored directory [Variant rules](#variant-rules) names.

Output: every changed page or variant running on a dev server.

## 4. Stress the structure

Skip this step for a cosmetic ask, and for variants the user has not picked from yet.
For each new or restructured component, read `skill://state-machine` and run it when the component has more than one state, then read `skill://break` and run it.
Fix what broke on the `break` page.
When either skill is missing, tell the user to run `bunx skills add jakubkrehel/skills --skill state-machine --skill break -g`, and continue without it.

Output: the `state-machine` and `break` page URLs, with every break fixed or listed.

## 5. Check, judge, then critique once

`screenshot.ts` and omp-agents' `scripts/browse.ts` list the edges that miss by a few pixels under every screenshot: look at each, and fix the ones meant to line up.
A repository with another screenshot tool gets one `screenshot.ts` run on the changed page as well.
When the request or a finding is about alignment, spacing, or padding, also run `bun ~/.omp/agent/scripts/measure-layout.ts <url> <selector>...` on the elements the user named, with the element that is right first.
Fix every delta it flags `MISS` and run it again until it flags none, then report its numbers beside the screenshot.
Every round, screenshot each changed page, variant, and step 4 page in the state the user will check, beside one sibling screen from step 2.
`read` each screenshot and fix what is visibly broken: overflow, clipped or wrapped text, a blank or loading state, a component that departs from its sibling, and misalignment the measurement did not cover.

For an open ask, spawn `task` with `agent: "taste-judge"` before the user sees the round.
The assignment holds the user's request in their words, the project's path, the path of each finished screenshot under its variant's name, and step 2's `Reference:`, `Borrow:`, and `Adapt:` lines; leave out your own opinion.
Fix what fails, or take another direction when it says so, then spawn a fresh judge; stop after the second verdict.
Rough variants go to one judge together, in one assignment: replace each `FAIL` with another structure, then show what still fails after the second verdict with the judge's reason beside it, since the judge can be wrong.
A settled ask skips the judge.

When the user accepts or rejects a look, record it before the next edit: `bun ~/.omp/agent/scripts/design-guide.ts add --verdict accepted|rejected --image <the screenshot he saw> --surface <name> --quote <his words> --lesson <the rule>`.
Add `--guess` when he gave no reason and the lesson is yours.
When a verdict contradicts a rule of the guide, change that rule too.
When the lesson holds beyond this screen, save it as a `pref-` project memory too, so sessions that never open the guide follow it.

The critique runs once the user approves the direction: by saying so, or by asking to merge, to mark the PR ready, or to ship.
In `/ship` it runs before the Interface review stage.
Spawn `task` with `agent: "design-critic"`; the builder never grades its own screenshots.
A subagent has no `task` tool: when the builder is one, it returns its screenshots and URLs to the parent session, which spawns the critic.
The assignment holds:

- the user's request in their words, and step 1's sentence;
- in `/ship`, the contract's `done_when` list from `ship_stage`, which the critic judges line by line;
- the URL of each changed page, variant, and step 4 page, and how to reach each state a URL cannot open;
- the sibling screens from step 2, with their URLs;
- for an app behind sign-in, the repository's smoke or verify guide that says how to sign in.

Fix every finding and criterion marked `BLOCKING`, then spawn a fresh critic with the same assignment.
Stop after the second critique.

Output: each round, the checked screenshots, with the measurement for an alignment or spacing ask and the judge's verdict for an open one; once approved, a critic report with no `BLOCKING` line, or the second report's open findings.

## 6. Hand off

Hand off as [Handing off a UI change](#handing-off-a-ui-change) says, and list:

- for an open ask, the judge's verdict in one line, and each `FAIL` left after the second verdict with its reason;
- before the direction is approved, the line "The design critic runs once you approve the direction.";
- each critic finding you left open, with the reason;
- each component or pattern you added where the app already had one, so the user decides whether the app should have two;
- the step 4 pages still running, which you delete when the user says so.

Present the variants unranked; the user picks.

## Variant rules

Name each variant after what it looks like, such as "Mode chip" or "Value slot", and save its screenshot under that name, such as `mode-chip.png`.
That name is the variant's ID, and every surface quotes it unchanged: the preview's labels and switcher, a Slack post and its image captions, suggested prompts such as "Implement Mode chip", and, with the screenshot's path, a subagent's handoff, the ticket, and the PR description.
Refer to a variant by its name alone, never by a number or letter: sharing two of five renumbers them, and the Suggestions block numbers its prompts with the same digits.
A pick that names a variant or shows its screenshot is settled, so build it without asking again; ask only when a pick by number could mean a variant or a suggested prompt.
Before tests or a review, screenshot what you built in the same state as the saved screenshot and compare the two; fix each difference, or name it in the report with its reason.
Keep every prototype and variant screenshot in the session's worktree, in a directory git ignores, and name its path in the reply: the repository's own, such as `tmp/`; otherwise create `prototypes/` and add it to the file `git rev-parse --git-path info/exclude` prints. Never `/tmp` or elsewhere outside the worktree.
Serve a prototype as a background job, as step 1 of [Handing off a UI change](#handing-off-a-ui-change) says.
References beyond the app: Arc UI at `https://uiarc.dev`, whose `llms.txt` lists its components, and the user's saved UI library when it exists, such as `~/Library/Mobile Documents/com~apple~CloudDocs/Documents/memory/zen/ui-library.md`.

## Handing off a UI change

Outside a `/ship` session, "live" means a running localhost URL the user can open, not a merge or a deploy.
When a UI change or a prototype is ready to test, or the user asks you to start a dev server for them, hand it off running:

1. Start the project's dev server yourself as a background job: a `bash` command ending in `&`, with `timeout: 0` and a `notify` matching its ready line, on a free port between 20000 and 39999. Leave it running after the reply.
2. Open that URL headless and screenshot the changed page in the state the user will check.
3. `read` each screenshot before you show it. Retake one that is blank, white, cropped, still loading, or framed differently from the real page.
4. Show the checked screenshots with the reply, and write out each running server's full URL, such as `http://localhost:24816/settings`, pointing at the changed page.

When the page needs a login the local server cannot complete, give each page as a login link that opens it signed in, never the bare page URL, and use the same links in the `review-pages` block.
When the repository's skills or project memory name a command that prints these links, use it.
