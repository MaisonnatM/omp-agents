# omp-agents

A local dashboard that lists, streams, and drives every omp session on one machine.
These are the words the interface, the docs, and the code use for its concepts.

## Sessions

**Session**:
One omp conversation, identified by its session id and kept in its session file.
_Avoid_: Chat, agent run

**Terminal session**:
A session whose omp runs in a terminal, which the dashboard reaches through its Collab room.
_Avoid_: CLI session, external session

**Dashboard session**:
A session whose omp the dashboard started in RPC mode, under a keeper.
_Avoid_: Managed session, RPC session

**Goal**:
An objective omp tracks for one session, with running, paused, budget-reached, and complete states and optional token accounting limits.
By default a dashboard goal advances with your prompts; automatic continuation is an explicit omp setting.
_Avoid_: Task (the agent's todo item), mission

**Loop**:
omp's `/loop` mode, which sends one prompt again after each turn: it waits for the prompt to repeat, runs, or is paused, with an optional limit of repeats or time and an optional command checked before each repeat.
_Avoid_: Iteration, **Harness loop** (a built-in routine)

**Advisor**:
The passive reviewer or reviewers configured by omp's advisor model role or WATCHDOG roster, enabled per session.
_Avoid_: Subagent, critic

**Past session**:
A session no omp process runs, read from its session file.
_Avoid_: Closed session, archived session

**Thread**:
A side session started on one agent reply, holding the conversation through that reply, which the transcript shows under the reply rather than in the sidebar.
_Avoid_: Branch, sub-session

**Cold session**:
A past session that omp's cleanup gzipped into its archive; the roster, History, and Resume no longer list it.
_Avoid_: Past session when referring to an archived file, deleted session

**Interrupted session**:
A dashboard session whose omp stopped while no dashboard server watched it, without **Archive session**, waiting to be resumed.
_Avoid_: Crashed session, orphan

**Discarded session**:
A dashboard session whose omp the dashboard ended after it sat idle, or to make room for a new session, that keeps its row under **Settled**, or in the Inbox while it asks you for something, and resumes from its session file when opened.
_Avoid_: Suspended session, sleeping session, hibernated session

**Private session**:
A dashboard session deleted with everything omp wrote for it once its omp stops, whether by **Archive session**, omp's `end_session` tool, or a crash; it never becomes a past or interrupted session.
_Avoid_: Incognito session, temporary session, ephemeral session

**Subagent**:
A session that another session's `task` call spawned.
_Avoid_: Child agent, worker

**Arena**:
Two or more subagents a session gives the same task so it can keep the best attempt, as the session's `arena` tool records it: its **runners**, lettered A, B, C in the order they started, its judge, the runner kept as the **base**, and the **grafts**, what the base took from other runners.
_Avoid_: Competition, race, tournament

**Agent definition**:
The named prompt, declared tools, and model choices omp discovers for a kind of subagent, which Settings › Agents previews before a new session starts.
It is not a running subagent.
_Avoid_: Worker

**Isolation sandbox**:
The directory under `~/.omp/wt` where omp runs a subagent's isolated task, with a marker naming the omp process that owns it.
_Avoid_: Workspace (see **Workspace**), worktree

**Keeper**:
The detached process that holds one dashboard session's omp and lends its stdio to one server at a time.
_Avoid_: Daemon, supervisor

**Pilot**:
A Project's mode in which one Pilot session drives the plan to done on its own, asking the user only at the start and on blockers it cannot settle.
_Avoid_: Autopilot (the ship workflow's mode), Keep going, auto mode

**Pilot session**:
The one session that runs a Project's Pilot: it plans, starts a session per step, answers their questions, and ends once every step is done.
_Avoid_: Orchestrator, lead session, manager

**Plan step**:
One step of a Project's plan, ticked when done, with sub-steps one level deep, kept in the project's `steps` in `project-list.json`.
_Avoid_: Todo (omp's todo tool), checklist item, task

**Project**:
A named effort that spans sessions and workspaces, with a goal, a checklist plan, decisions, and a dated log that every session in it receives at start.
_Avoid_: Epic, initiative, workspace

**Project memory**:
The decisions, facts, and lessons the sessions of one git repository share through the starter kit's `project_memory` tool, kept on `refs/omp/memory`, with the brief and catch-ups that tell each session what other sessions landed and remembered.
It is separate from omp's own memory.
_Avoid_: Shared memory, team memory, knowledge base

**Preference**:
A project memory whose slug starts with `pref-`: how the user wants things in one repository, said once, and kept in the context of every session and subagent there.
_Avoid_: Taste rule, feedback memory

**omp memory**:
What omp itself recalls across sessions of a workspace, through the store its `memory.backend` setting picks, which Settings › omp memory shows and edits.
It is separate from project memory.
_Avoid_: Memory (bare), Agent memory, Long-term memory

## Collab

**Host**:
The omp process that runs a terminal session and owns its Collab room.

**Guest**:
A participant that joins a host's room; the dashboard joins every room as the guest `omp-agents`.
_Avoid_: Client, viewer

**Room**:
The Collab channel through which a host shares one session with its guests.

## Interface

**Get started**:
The step-by-step setup for a model-provider sign-in and a first session, with optional steps between them, in a dialog that opens at `#get-started` and automatically on a vacant first-run home, and that closes into a bottom-right bubble until setup is done or skipped.
Its checks reflect real setup; only its dismissal, its closed state, and the step on screen stay on this computer.
_Avoid_: Onboarding, tour, checklist

**Sidebar**:
The column down the window's left side: the omp mark and the command menu at its top, the search field, the roster, and at its foot the page icons and the plan quota of each provider, with this computer's memory while it runs low.
_Avoid_: Nav, navigation rail, left panel

**Window header**:
The row across the top of the window, above the page, that drags the desktop window and holds Back and Forward while the sidebar is closed or floats; an open docked sidebar holds them, and the page takes the row's place. The window shows one page at a time, and Back and Forward walk its own history.
_Avoid_: Title bar, header tabs (removed), tab strip

**Roster**:
The sessions of the selected Workspace, as the sidebar sorts them by what they need: **Needs you**, **Working**, **Settled**, and the interrupted and ended ones under **Past**.
_Avoid_: Session list

**Inbox**:
The page, at `#inbox`, that lists what waits on you, ranked by what it waits on: sessions that ask you something, wait for your next message, or finished a turn you have not read, the interrupted sessions and the ones stopped while idle that still ask you for something, the pull requests in **Your move**, and the programs outside the dashboard that are blocked, failed, or done.
The list sits on the left and a reader on the right, which shows the open item's conversation or pull request; a pull request a session works on folds into that session's row.
**Filter** narrows the list by type, status, Workspace or repository, and read state; **Display** adds the snoozed items or puts the unread first; a row's actions, shown while you point at it, archive its session, clear a program, or act on its pull request.
**Done** takes an item out until it waits on something new, and reads a finished turn; **Snooze** hides it for an hour; both stay in this browser.
_Avoid_: Queue, triage, to-do list

**Board**:
The page, at `#board`, that shows every running session of every Workspace at a glance, each as a card in the column of its status: **Asks you**, **To review**, **Working**, **Waiting**, and **Idle**.
It only shows and opens sessions; the Inbox is where you answer and clear what waits on you.
_Avoid_: Kanban, overview, herd view

**Ship stage**:
Where a /ship run is, in order: **Ticket**, **Plan**, **Build**, **Draft PR**, **Interface review**, **Code review**, **Ready check**, **Live**, and **Merged**.
At **Live** the run can do live work on its pull request: **Rebasing**, **Fixing comments**, **Fixing CI**, or **Reply needed**.
The `ship` extension names them `implement`, `thermonuclear`, `ready_gate`, and so on; the dashboard always uses these names.
_Avoid_: Step, phase

**Targeted checks**:
The commands a repository's `.omp/targeted-checks.json` names, by path glob, for the files a change touches; a finished change shows each one passed after its last edit.
In omp-agents they are `bun run test:agent` on the changed files' tests, `bun run typecheck`, and `bun run lint`, the same as `AGENTS.md`; the screenshot a UI change needs stays with `.omp/ui-paths`.
_Avoid_: Targeted tests


**Workspace**:
A repository's main checkout, or a directory outside git, that sessions run in, which the filter button beside the sidebar's search field filters by; a session in a linked git worktree counts in its repository's workspace.
_Avoid_: repo, folder

**General workspace**:
The Workspace named `general`, backed by `~/code`, where every session that ran in a home folder directory outside every repository, such as `~`, `~/code`, or `~/tmp`, counts.
_Avoid_: misc workspace

**Project code**:
The extensions, hooks, tools, TypeScript slash commands, MCP servers, settings, and language server configs a repository commits for its own sessions, which omp would run with your permissions; skills, agents, and rules are prompt text, not project code.
_Avoid_: Project setup, plugins

**Trusted project**:
A repository's main checkout, or a folder outside git, whose project code you trusted piece by piece in the trust dialog, each piece by its contents, so a new or changed piece asks again; every worktree of the repository shares its trust.
_Avoid_: Allowed project, approved folder, trusted workspace

**Notice**:
An entry on the Notifications page: what a check found or how an update went.
_Avoid_: Alert, notification (reserved for session notifications)

**Overview**:
The first tab of the session details sidebar, which lists the view's **Subagents**, **Files**, **Images**, and **Sources**, each a section that folds.
_Avoid_: Session card (its former place, a card over the transcript), Todos card, details card, changes card

**Review draft**:
The review a **Review** session saved of one pull request, with its verdict, summary, and findings, which waits in the dashboard for the user to accept, edit, and post.
_Avoid_: Pending review (GitHub's own unsubmitted review), draft review

**Artifact**:
A standalone HTML page, Markdown document, or SVG image an agent made in a session for the user to view and reuse apart from its replies, with every version the agent saved of it.
It is not omp's artifacts directory, where omp keeps a session's tool output and subagent files.
_Avoid_: Canvas (the Browser's board of frames), document, attachment

**Pinned comment**:
A note the user attaches to lines of a session's diff or to a passage of a Markdown artifact, which waits above the composer and leaves with the next message.
_Avoid_: Annotation, review comment (a pull request's)

**Canvas**:
The Browser's board of frames, each the session's app live at a screen size, where the user selects an element, changes its styles and text, and sends the changes to the session with **Apply**.
_Avoid_: Playground, design mode, editor

**Studio**:
The Browser's design board, where the user captures a page of the session's app as a frame, asks the session for **Takes** on it, compares each take with the original, keeps one, and sends it to the session to build.
_Avoid_: Board (the page of running sessions), Canvas, Paraframe

**Take**:
One redesign of a **Studio** frame, a standalone HTML page a subagent of the session writes; **Five takes** asks for five different ones, **Duplicate and improve** for one.
_Avoid_: Variant, generation, version

**Style guide**:
The **Studio**'s record of the app's look (colors, corner radius, type, icons) in `style.md`, learned from each captured page and each kept **Take**, and edited by the user in the Style tab; every take prompt includes it.
_Avoid_: Style sheet, brand kit

**Nitpick**:
One small fix to a **Take** that the session's review lists, with a title, a why, and the exact HTML it replaces; the Studio's **Nitpicks** tab previews it on the take, accepts it into the take, dismisses it, or undoes it, and marks it **Outdated** once the take changed so it no longer applies.
_Avoid_: Suggestion, comment, lint

**Point**:
The **Studio**'s way to aim a change at one element of a **Take**: the user clicks the element in the take, and the session's new take changes only that element. It reuses the **Canvas**'s element picking inside the take's page.
_Avoid_: Select (the Browser's own picking), inspect

**Activity**:
What the page records of how its user uses the dashboard, by registry id only, which Settings › Activity reports.
_Avoid_: Usage (omp's requests, in Analytics), analytics, telemetry

**Screen size**:
The screen the Browser shows the session's app on: **Fit panel**, the Browser's own size with a mouse, or **Mobile**, **Tablet**, or **Desktop**, each a fixed size with the pointer and identity of an iPhone, an iPad, or a computer.
_Avoid_: Device (see **Paired phone**), device preset, viewport, breakpoint

## Unattended work

**Routine**:
A task a Workspace does on its schedules, its triggers, or both: each run starts a new session there with the routine's message.
Its task is a message, or a shell command whose report the session gets with the message.
Every routine belongs to the one Workspace whose **Routines** tab, or whose session, made it, and stays there.
_Avoid_: Cron job, automation

**Trigger**:
What also starts a routine's run when something happens: a Slack message waiting on you, a pull request changing status, or a call to the routine's webhook.
The run gets what the trigger saw.
_Avoid_: Hook, event listener

**Webhook**:
A trigger that starts a run of one routine when a program on this computer sends a `POST` to the routine's own address, whose secret token only that routine has.
The run gets the request's body.
_Avoid_: Hook URL, callback

**Scheduled send**:
One message to a session, or one new session's start, that waits for a time.
_Avoid_: Delayed message, routine

**Repair**:
A session that Fix CI, Fix CI and conflicts, Resolve conflicts, Address comments, or Babysit until merged started on a pull request, or that **Keep rebased** started on a conflict: it decides what it can alone and ends itself once done.
The sidebar's **Repairs** section lists it while it works or waits on GitHub. Once it stops for you, with a question or a turn that left work for you, it moves to its Workspace and the Inbox until you answer.
A fix sent to the session that already owns the pull request stays where that session is.
_Avoid_: Autopilot (see ship), queue, lane

**Harness loop**:
The built-in routine **Daily harness loop**: each weekday at 17:00 it reads the failures since its last run, assigns each to the layer of the harness that caused it, and finds one fix per cause, each with its regression case in gate-eval.
It applies a fix itself when the **Autonomy ladder** lets that fix's change class, and otherwise proposes it; on Fridays it adds a digest of the week's automatic applies.
It is blameless: it names a layer, never a model, an agent, or a person.
On Mondays it takes a weekly pass over the last 7 days: it checks the week's fixes held, groups the week's failures, and saves five past failures of the main cause as replay tasks; it took over the weekly harness review and the weekly retro.
Each run adds its failures and the fixes that landed to the **Failure ledger** and reports the ledger's recurrence rate after fix.
_Avoid_: Retro, postmortem, incident review

**Failure ledger**:
The **Harness loop**'s record of every harness failure it found, one per cause: the day and session that showed it, the harness layer it blames, each fix landed for it with its commit, and each later session that showed it again.
Its recurrence rate after fix is the fixed failures seen again on a day after their newest fix landed, over the failures fixed; each run prints it against the previous run's.
`scripts/harness-ledger.ts` alone writes it, to `harness-ledger.json` in the dashboard's config folder.
_Avoid_: Incident log, failure log

**Autonomy ladder**:
The rung each change class of a harness fix is at, which says whether the **Harness loop** may apply a fix of that class: rung 0 proposes it and waits for the user, rung 1 applies it and lists it in the run's reply, rung 2 applies it and lists it only in the Friday digest.
The classes are memory, prompt, lint, gate-tighten, gate-loosen, and code for harness fixes, and feature, qol, removal, copy, polish, and perf for product changes to the dashboard, which start at rung 0; feature and removal never leave it, and the others stop at rung 1.
`scripts/harness-ladder.ts` computes every rung from evidence, the commits that carry a `Harness-Change` trailer, their reverts, and the user's messages in the loop's sessions; the agent never writes one.
Five clean applies in a row move a class up a rung, a revert or an "undo" moves it down, and two of those within 7 days freeze the ladder, every class at rung 0, until the user says "unfreeze".
_Avoid_: Trust level, permissions, autonomy score

**Memory dreaming**:
The built-in routine **Nightly memory dreaming**: it reads the sessions since its last run in every git repository and those repositories' project memory, and proposes numbered merges, deletions, rewrites, new memories, and changes to a repository's own files, applying the memory items only once you pick them.
_Avoid_: Memory cleanup, consolidation, memory review

**Owner**:
The one server that holds `server.lock` and runs the unattended work.
_Avoid_: Leader, primary

**Calendar**:
The module page that lays out one week of unattended work, Monday to Sunday: each routine's runs and coming slots, and each scheduled send, plus the sessions waiting on CI, which have no set time.
It stores nothing; it reads the routines and scheduled sends the core keeps.
_Avoid_: Schedule, agenda, timeline

**Slot**:
A time a routine's schedules will start a run, shown dashed on the Calendar until it runs; a day with more than three of one routine's slots shows them as one.
_Avoid_: Occurrence, upcoming run, event

## Sport

**Workout**:
One training session the plan schedules on a day, such as a fingerboard and limit-bouldering evening, with its exercises and the load each one calls for; the Sport page shows it as « Séance ».
_Avoid_: Session (see **Session**), template, training session

**Workout log**:
What the user actually did on a day, planned or not: the loads used, the boulders and routes climbed with their French grade, and how it felt; the Sport page shows it as « Journal ».
_Avoid_: Session log, entry, history

**Target**:
A result the user trains toward, such as a 119 kg total finger max or 8a in bouldering, optionally with a date; the Sport page shows it as « Objectif ».
_Avoid_: Goal (see **Goal**), objective

**Pain flag**:
A pain the user rated 3 out of 10 or more, with where it hurts, which changes the coming days' workouts; finger pain drops the fingerboard for 7 days.
It shows on the Sport page and in the week the `sport` tool reads, never under the bell.
_Avoid_: Alert, notice (see **Notice**), injury

**Measurement**:
A dated number for one metric, such as a finger max of 112 kg on a test day or a bodyweight of 82 kg; the newest one up to a day sets that day's loads.
_Avoid_: Test result, record, value, entry

**Phase**:
A dated stretch of the plan with its own weekly slots, such as a strength block; phases never overlap, a day between two of them has no workout, and a load logged in one phase never carries into the next.
_Avoid_: Cycle, block, period, mesocycle

**Deload week**:
A week inside a phase, named by its Monday, that follows the phase's lighter slots instead of its normal ones.
_Avoid_: Rest week, recovery week, off week

**Routine (Sport)**:
A named list of exercises the plan repeats outside the workouts, such as « Mobilité hanche » or the evening stretches, which a habit can name; an exercise whose `opensAs` lists a routine's exercises opens on the Sport page as their demos.
It is not a Workspace's routine (see **Routine**).
_Avoid_: Program, circuit

**Routine check**:
One day's ticks of a routine's exercises, which the Sport page sets under **Chaque jour** and keeps in `sport.json`; only the page sets one, never an agent.
_Avoid_: Habit log, done mark

**Per side**:
An exercise done once on the left then once on the right in each set, such as a stretch held on each leg, whose sets and hold count one side; the Sport page writes its dose « par côté ».
_Avoid_: Each leg, both sides, bilateral

**Hold (timer)**:
One timed effort in the routine timer, one set of one side of an exercise, between the 5 s changes or the exercise's rest.
_Avoid_: Rep, round, interval

**Demo**:
An exercise's YouTube video with three cues and an optional caution, which the Sport page shows as a thumbnail and loads only when the user clicks play.
_Avoid_: Tutorial, clip, embed

## Learning

**Track**:
One thing the user is learning, from where they stand to where they want to be, such as « Surf : passer du niveau 2 au niveau 4 »; it holds a learning goal, a skill map, the first try, sources, mistakes, the next exercise, and the weekly tests. The Learning page shows it as « Parcours ».
_Avoid_: Course, class, subject, path

**Learning goal**:
The real situation a track prepares for, with the time it takes, the tools the user may use, and what success looks like; the Learning page shows it as « Objectif ».
It is not a Sport target (see **Target**).
_Avoid_: Goal (see **Goal**), objective, target

**First try**:
The user's answer to the final exam on the track's first day, kept verbatim with how sure they felt; it is saved once and never overwritten, so later progress has a fixed point to compare with. The Learning page shows it as « Premier essai ».
_Avoid_: Baseline, pretest, diagnostic

**Bucket**:
Where the first try left one subskill: done alone, done with a hint, or not done even with a hint; it is set from the first try and kept as the skill's level moves, and the class is built around the last two. The Learning page shows it beside the skill as « 1er jour ».
_Avoid_: Category, group, tier

**Source**:
A practitioner's primary text or recording for one gap in the skill map, cited down to the section or timestamp, with the practitioners' term for it, one good explanation, a real example, and a counter-example; the Learning page groups them by subskill under « Sources ».
_Avoid_: Reference, link, resource

**Mistake**:
One thing the user got wrong, with what they were trying, what they said, what they missed, how sure they felt, the smallest hint that would have helped, a new setting to check it again in, and whether they later caught it alone, with the hint, or missed it again; the Learning page shows them as « Erreurs ».
_Avoid_: Error, wrong answer, miss

**Confident mistake**:
A mistake the user made at confidence 4 or 5; it is rechecked before the others, and the Learning page marks it « Sûr mais faux ».
_Avoid_: Overconfidence

**Next exercise**:
The one assignment the next learning session opens with; the Learning page shows it as « Prochain exercice ».
_Avoid_: Homework, task, todo

**Weekly test**:
A problem the user has not seen, done without AI at the end of the week, with its result; the Learning page shows them as « Tests de fin de semaine ».
_Avoid_: Exam, quiz, check

## Phone access

**Phone access**:
The dashboard served to the user's own phone through Tailscale, turned on in Settings › Phone access.
_Avoid_: Remote access, mobile app

**Paired phone**:
A phone that scanned a pairing code and holds its own device key, listed in Settings › Phone access.
_Avoid_: Device, client

**Pairing code**:
The one-time code, shown as a QR and a link, that signs a phone in. It works once and expires after five minutes.
_Avoid_: QR code, invite

## Distribution

**Starter kit**:
The optional omp setup in `templates/omp/` that one command installs into omp's agent directory.
_Avoid_: Template, preset, config pack

**Workflow**:
An omp skill whose `SKILL.md` frontmatter names `workflow` in `metadata.tags`, such as the starter kit's `ship`, which Settings › Workflows lists; authored workflows are editable and packaged workflows are read-only.
It is not a GitHub Actions workflow under `.github/workflows/`.
_Avoid_: Playbook, procedure

**Extension package**:
An installed marketplace plugin, npm/git/linked plugin, or registry skill, identified separately for its user or project scope.
_Avoid_: Loaded extension, workflow

**Contribution**:
A skill, command, agent, hook, tool, MCP server, rule, prompt, or executable extension supplied by a package or discovery source; being discovered for a workspace does not mean it is loaded in a running session.
_Avoid_: Plugin, package
