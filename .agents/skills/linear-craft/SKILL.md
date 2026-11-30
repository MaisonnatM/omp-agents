---
name: linear-craft
description: Review a screen, a feature, or a feature plan against the craft lessons of Linear's design team, and report numbered findings. Review only.
disable-model-invocation: true
---

# Linear craft review

Linear made a dull category, the issue tracker, feel like a high-taste product through four things: a strong **opinion** about how the work should go, **instant** speed, thousands of small interaction **details**, and a **process** that dogfoods and explores before it ships.
This skill holds a target to that bar and reports numbered findings the user picks from later ("fix 1-4"). It edits nothing.

Driving the app is read-only: open, hover, type into filters, and close without sending, saving, deleting, or starting work. A later "fix 1-3" is a separate task.

It owns product opinion, speed, interaction behaviour, and process. Hand everything else to the skill that owns it, under **Elsewhere** in the report: visual polish and motion timing to `better-ui` and `emil-design-eng`, missing loading, empty, and error states to `screen-states`, accessibility, copy, type, color, and layout to their `better-*` skills, new patterns in a pull request to `app-consistency-review`.

## Steps

### 1. Name the target

Read the invocation as a **screen** (a part of the dashboard, such as "the model picker"), a **feature** (a flow across screens, such as "Board tasks"), or a **plan** (a file, a Linear issue, or pasted text describing something not built yet).
A branch or pull request is a feature: review the surfaces it touches as they stand, not the diff.
With no argument, take the screen or feature the conversation last changed; when there is none, ask which.
Done when you can write one line: the target, its type, and what is out of bounds.

### 2. Find the daily path

Locate the target through the Interface map in `docs/code-layout.md`, take its names from `GLOSSARY.md`, and read what `docs/usage.md` says it is for.
For a plan, locate the existing surfaces it lands on the same way.
Write the **daily path**: the three to six actions a user repeats on this target every day.
Done when the daily path is written and every step names the component file that draws it.

### 3. Use it

Drive the running dashboard through `skill://headless-browser` and walk the daily path twice: once with the mouse, once with the keyboard only.
Open every menu and picker on the path, type into its filter, select and deselect, hover three tooltips in a row, and reload the page and switch sessions to watch for waits.
Read the component code for what a screenshot cannot show: focus on open, list order on select, whether a change paints before the server answers.
For a plan, walk the daily path as the plan describes it, step by step, as the user would.
With no dev server running, work from the code alone and list each behaviour you could not watch under **Not checked**.
Done when every daily-path step was performed (or, for a plan, narrated), with a screenshot path or a plan quote for each.

### 4. Apply every rule

Take the lenses for the target type, and give every rule in them a **verdict** in a private ledger: *finding*, *holds*, or *n/a*, each with one line of evidence.

| Target | Lenses |
| --- | --- |
| Screen | Opinion, Speed, Details |
| Feature | Opinion, Speed, Details, Process |
| Plan | Opinion, Speed, Process, and each Details rule the plan's interactions reach |

A finding needs evidence, and its **class** says which kind: *Observed* (a screenshot or a step you performed), *Code* (a `file:line` that shows the behaviour without your having watched it), or *Plan risk* (the plan's own sentence or silence; never call unbuilt behaviour a defect). A hunch with no evidence goes under **Not checked**.
Give each finding a **reach**: *Daily* (on the daily path), *Weekly*, or *Rare*. Linear's lesson is that small everyday details keep users, so reach ranks findings, not how big the fix is.
Done when every rule in the applicable lenses has a verdict.

## Rules

Each rule: its word, what Linear did, then what to look for.
For the full story behind a rule, or when the user asks why, read `references/linear-evidence.md`.

### Opinion

- **Point of view**: due dates sit in a submenu and show only once set, because dates on everything make most teams worse; Linear listens to customers but builds its opinion, not every request. Look for fields, options, and settings shown by default that are right only some of the time.
- **One owner**: one assignee per issue, one lead per project. Look for two places that set the same value, two controls that do the same task, and work with no clear owner.
- **Input shape**: project updates use a small comment-like box with no template, so updates stay short for the many who read them; an email box invites long text, a chat box short. Look for an input whose size, template, or placeholder invites a different length than the content wants.
- **Scan**: the health picker (on track, at risk, off track) shows a manager scanning a hundred projects where to look, and agents in the sidebar show waiting, in progress, or done. Look for lists where the user must open an item to learn its state.
- **Fit the job**: a habit tracker earns sounds and a growing tower; an issue that explodes would be wrong; Linear's Snake game unlocks after clearing an inbox and is hard on purpose, so you lose fast and get back to work. Look for celebration or play that slows a work tool, and for delight that does not return the user to the work.
- **Intent first**: code review opens on a summary of what the change means, grouped by theme in logical order, before the files; agent changes come with a show-changes view and a summary. Look for raw output (diffs, logs, tool calls, agent edits) shown with no human-readable account of what changed and why.
- **Honest numbers**: the pull request header counts only meaningful lines, leaving out tests and generated files, and its icon was reworked so the count is not read as the PR number. Look for counts that inflate the real size, and numbers that can be mistaken for a neighbouring number.

### Speed

- **Instant**: there are no loading screens; the whole workspace lives in the client and writes go to the server in the background; a pen whose ink came a second late would be unusable. Look for a spinner or skeleton over data the event stream already delivered, a change that paints only after the server answers, and a dialog that blocks while saving. Work that truly needs the server keeps an honest pending and failure state; the finding is the avoidable wait, not the indicator.
- **Keyboard**: the same system drives the interface and the keyboard actions, so the app feels like one thing. Look for a daily-path action with no shortcut or command-menu entry, and a shortcut that exists but no tooltip shows.

### Details

- **Type to filter**: the label picker opens with its text box focused; typing filters and the arrow keys move. Look for a picker or menu that opens without focus in its filter, or needs the mouse to move through options.
- **Selected first**: labels already set are grouped at the top when the picker opens. Look for a multi-select that scatters the chosen items through the list.
- **Stays put**: a label picked in the moment stays where it is, so undoing a mistake is one click; it moves to the top only the next time the menu opens, and deselecting works the same way. Look for a list that reorders under the pointer on select, deselect, or a live update.
- **Safe path**: a triangle-shaped safe zone keeps a submenu open while the mouse moves diagonally toward it. Look for a hover-opened submenu or flyout built outside `web/components/ui/menu.tsx`.
- **Warm tooltips**: nearly every button has a tooltip; the first waits about a second, the next opens at once because the user is browsing, and controls used all day open faster. `web/components/ui/tooltip.tsx` already does this (700ms, `QUICK_TOOLTIP_DELAY`). Look for an icon-only button with no tooltip, a native `title`, a tooltip built outside that file, and a daily-path control on the slow delay.
- **Origin**: a menu grows out of its trigger in the direction it opens. `POPUP_MOTION` in `web/components/ui/popover.tsx` already does this. Look for a popup or panel that bypasses it.
- **Signposts**: the sidebar toggle's icon shows open or collapsed, and hints at drag-to-resize, click-to-close, and its shortcut. Look for a toggle whose icon hides its state, and a resize handle or gesture with no hint.
- **Purposeful motion**: only what confirms an action moves, such as an issue dropping into its status bucket; animating everything makes a "Christmas tree". Look for motion that confirms nothing.
- **Derived theme**: every theme is three inputs (accent, background, contrast) from which about ninety colors are derived, so users personalize without making it ugly. Look for a one-off color or a new hand-set variable where a derived token exists.

### Process

- **Basics first**: "why build new features if the basics don't work every day?"; every engineer made one quality fix a week for two years. Look for a new surface added on a daily path that still has open friction.
- **Directions**: for code review the team built five working directions and tried them on their own work in production, not only in Figma. Look for a plan that commits to one layout for a surface with no precedent in the app.
- **Dogfood**: early on Linear built only what the team needed to build Linear. Look for a feature nobody here will use on their own work before it ships, and for a plan with no step where they do.
- **Polished later**: "nobody's really waiting for new features"; Linear ships later and polished over on time and half-baked. Look for a plan that cuts the details to a later version.

## Report

```
**linear-craft · <target>** (<type>; <R> rules: <F> findings, <H> hold, <N> n/a)

1. **<Rule>** · <Daily|Weekly|Rare> · <Observed|Code|Plan risk> · `<file:line>` or <screen region> or <plan section>
   Saw: <what happens now>.
   Linear: <what Linear does, one clause>.
   Fix: <the change, in the user's terms>. Check: <what the user sees once it is fixed>.

Holds: <up to five rules the target already meets, by name>
Elsewhere: <issue> → <owning skill> (only what you saw; at most three)
Not checked: <rule or state, and why>
Pick numbers to fix, e.g. "fix 1-3".
```

Order findings by reach, Daily first, then by how often the user meets them. One finding per root cause; at most ten, and say how many Rare ones were left out.

## After the report

The review edits nothing. When the user picks numbers, build them through `skill://design-workflow`, with before and after screenshots, one finding per round.
