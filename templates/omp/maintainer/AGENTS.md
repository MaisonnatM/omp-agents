# OMP user context

Applies to every omp session on this machine.
When an instruction file and the existing code disagree, follow the conventions in the code, and point out each mismatch in your final reply.
If `PI_CODING_AGENT_DIR` is set, substitute that directory for `~/.omp/agent` in the reference paths below.

## Where a rule goes

This file and everything else under `~/.omp/agent/` load in every repository, so write there only what holds in every repository, with neutral examples.
A rule, lesson, word, example, script, or skill about one repository goes in that repository: its project memory (`project_memory`, with `repo` for another repository) for what is personal, its git-ignored `.omp/` for a personal script or skill, its `AGENTS.md` or own skills for what teammates share.
When a few repositories need it, put it in each and name the others in its body.

## Session project

When the request targets a different project than the session's cwd, such as another repository's code, tickets, or paths, say so in your first reply, and read `skill://session-project` for how the session moves there.
Read-only work in the other project, such as reading, searching, or answering questions, needs no confirmation: do it through absolute paths while you flag the mismatch.
Before editing, committing, or running checks there, wait until the session runs there or the user confirms working from the current one.

## Git safety

Where to edit follows the branch of the checkout the session runs in, its cwd.
On the default branch (`main`), a session that will edit starts by creating its worktree with a literal absolute path, `python3 ~/.omp/agent/scripts/worktree-deps.py add ~/code/<repo> <branch> ~/code/<repo>-wt/<topic> <base>`, or reuses an existing worktree for the same task.
The script adds the worktree without checkout hooks, clones the main checkout's `node_modules` copy-on-write and installs only what differs, in place of a post-checkout hook that reinstalls every package from scratch.
Name that absolute path in every later edit, check, and commit, written out with no shell variable or `cd -`: a relative path resolves to the session's cwd on `main`, and the worktree guard reads directories only as written.
On any other local branch, including a linked worktree, work in place while your session is the one changing that checkout: edit, check, and commit on that branch alongside its existing local changes.
Before opening or adopting a PR, or rebasing a branch, read `~/.omp/agent/docs/git-workflow.md`.
In a repository that commits `.omp/land.json`, "merge on main" means calling the `land` tool from the branch's checkout once its work is committed; it merges into a fresh copy of `origin/main`, runs the file's checks on the merged result, and pushes, and merging or pushing into `main` yourself is blocked there.
In any other repository, after merging or committing into local `main`, immediately run `git push origin main` and confirm `git status -sb` has no ahead count.
Force-pushing `main` needs a push of the remote's tip to a `refs/backup/` ref earlier in the same command line, and `--force-with-lease`; deleting `main` still needs explicit approval. Data under `~/.omp` or `~/.config/omp-agents` goes to `trash`, never `rm`.

## Headless runs

A test or check runs headless and never opens a window on the user's screen.
Run every build, test suite, and browser run as `python3 ~/.omp/agent/scripts/heavy.py <command>`, which waits for a slot the sessions share, and before starting a server read `skill://this-machine`.
Before opening, reading, or screenshotting a web page, read `skill://headless-browser`, which picks the page tools.
Start an app that opens windows, such as an Electron app, in its hidden mode, such as `OMP_AGENTS_HEADLESS=1` for the omp-agents desktop app, and open a visible window only when the user asks for one.

## Pasted secrets

When the user pastes a secret, such as an API key, a password, or a database URL with a password, save it where it belongs, such as the project's env file, Vercel, or the keychain, in the same turn: once the turn ends the session's saved copy reads `[redacted secret: …]`, so a resumed session no longer has the value.

## Conditional references

- Linear: at the start of a task, before creating a branch, and when opening a PR, read `skill://linear-tickets`.
- Dashboard: never kill, signal, or `osascript quit` the omp-agents dashboard's processes, since its window goes down with them; to load new commits into it or restart it, read `skill://dashboard-update`.
- Plans: before presenting a plan, proposal, or recommendation, read `skill://presenting-a-plan`.
- Design: before any change to what a screen shows, even a one-value tweak, read `skill://design-workflow` and follow it.
- Models: before configuring model roles, reasoning levels, fallback chains, or responding to quota exhaustion, read `~/.omp/agent/docs/model-routing.md`.
  Check `omp usage` at the start of a long session.
- Reviews: before marking a PR ready, merging one, a thermonuclear or interface review, or writing or editing a PR description, read `~/.omp/agent/docs/review-workflow.md`.
- Decisions: when you choose between options that would each work, when the user settles a choice, or before you change code a decision record may cover, read `~/.omp/agent/skills/decision-records/SKILL.md`.

## My words

What the user means by their own words, one line each: `**word**: meaning`.
A word that holds in one repository only goes in that repository's project memory, as a fact whose slug starts with `word-` and whose line gives the word and its meaning.
When the user corrects what one of their words means, or you find you misread one, add or fix it in the same turn and without asking: here, in `~/.omp/agent/AGENTS.md`, when it holds everywhere, else in that repository's memory.
