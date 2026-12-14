# Token cost

What a request costs and where the cache helps.
`bun scripts/token-audit/report.ts --days <n>` prints the current figures: cost by agent and billing type, cache writes by cause, helper cost by agent kind, and each tool's error rate.

## Findings without a change

- **The cache layout is already right.** Tools and the system head sit before a 1-hour breakpoint, the date rides in the conversation, and three requests of one run had byte-identical tools and system blocks.
- **A 1-hour conversation cache loses money.** It would save the $48 of idle 5-minute-to-1-hour rewrites but bill every tail write at twice the input price instead of 1.25 times, about $200 more; `cache-tail.ts` keeps the 5-minute tail.
- **Large outputs already go to files.** omp spills long tool output to `artifact://` and the average `read` result is 4.2k chars.
- **Most prefix breaks follow a real change.** Of 85 breaks within 5 minutes, 29 follow a new system prompt digest, such as a `/move` or a new day, and 15 a thinking level change, some both; 22 happen mid-turn with no entry that explains them.

## Worker model replay

`scripts/token-audit/model-replay.ts` replays real worker prompts so a model swap is judged on the work workers did.

1. `bun scripts/token-audit/model-replay.ts candidates --repo <repository> > tasks.json` lists `poteto-agent` and `task` subagent prompts of the last 14 days in that repository.
   Each entry's base is the commit the prompt names, else the target branch at the time the worker started, and its `paths` are the checkouts the prompt names, which a replay points at its own clone.
   Prompts that point at `local://` or `agent://` files are left out, since those files lived in the parent session.
   `candidates --sessions <id,...>` lists the sessions it names instead, whatever their age or agent, by their full id or its last 8 characters, main sessions included, and prints why it left one out.
   A main session's prompt is its first request: the user's first message, or the skill they invoked as omp expanded it, where only the words the user wrote count for a named commit and for `local://` or `agent://` files.
   A session whose worktree `<repository>-wt/<name>` is gone takes its base from the repository.
   The weekly harness review in `src/server/built-in-routines.ts` lists the five failures it picks this way.
2. Keep the entries worth replaying: ones that change code, whose base is the state the worker saw.
   A worker on a feature branch saw commits main did not have yet; replayed from main, it cannot do the part that needs them, as the pilot's replays of `760ccfb8` reported.
3. `bun scripts/token-audit/model-replay.ts run --tasks tasks.json --models anthropic/claude-opus-5-5:auto,anthropic/claude-sonnet-5-5:auto --out ~/.cache/omp-model-replay/<name>` runs the repository's `.omp/land.json` checks once at each base, then replays each task on each model under `--max-cost` (15 dollars) and `--max-time` (45 minutes).
   The folder must sit outside every checkout, and `run` refuses one inside: in the first pilot, replays in a clone under a worktree's `tmp/` read that worktree too.
   Each replay works in a new repository that holds the base's history and nothing after it: no branch, no tag, no remote, and no commit from later work.
   omp runs under macOS's `sandbox-exec`, which hides the task's repository, every folder whose name starts with it, such as `<repository>-wt/`, and their omp session folders, where the original worker's change and transcript sit; `run` works only on macOS.
   git rewrites every `https://`, `http://`, `ssh://`, `git://`, and `git@` address to a missing folder, and gh starts with no sign-in, so a replay can neither fetch later work nor push; a task that needs GitHub, such as reading a pull request, cannot do that part.
   In the second week, before these limits, Composer copied the original change on three of five tasks, from a worktree, from a later `main` the clone held, and with `git cherry-pick`, and force-pushed a branch of the real repository.
   A replay loads only `cache-tail.ts` of the kit's extensions, so it cannot land or touch the dashboard, and every model gets the same prompt and tools.
   A config overlay points every model role and fallback chain at the replayed model, so its subagents run on it too and a usage limit cannot hand the work to another model: before it, a model over its limit was silently answered by Opus.
   `answeredBy` in each `result.json` counts the requests per model; a replay another model answered part of is left out of the summary and the judging.
   A replay whose session ends on a model error, such as a usage limit, is removed, so the next `run` retries it rather than counting an empty change.
   Its session files stay in the run's folder, so they do not count in `~/.omp/stats.db` or `report.ts`.
4. `bun scripts/token-audit/model-replay.ts judge --out ~/.cache/omp-model-replay/<name>` asks the judge model, Opus by default, to compare the `--baseline` model's diff, Opus by default, with each other model's, shown as A and B in random order, and to list each one's defects.
5. The summary per model shows how many replays break nothing that worked at the base, empty changes, cost, requests, and minutes per task, and judge wins, ties, and losses.
   A test that already failed at the base, often from this computer's setup, is not counted against a replay that still fails it.
   `summary --by-task` adds one row per task and model: whether it keeps the base's checks, how many checks that failed at the base now pass, and its checks, files changed, and cost.
   Swap a worker's model only when the cheaper model keeps the checks as often and loses no more judge verdicts than it wins, over at least 20 tasks.
