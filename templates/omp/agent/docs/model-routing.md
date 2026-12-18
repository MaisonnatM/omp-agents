# Model roles and fallbacks

Read this before configuring models, reasoning levels, fallback chains, or responding to quota exhaustion.

## Sources of truth

Roles live under `modelRoles` in `config.yml` inside `PI_CODING_AGENT_DIR`, or `~/.omp/agent` when unset; `omp config get modelRoles` is authoritative.
Fallbacks are `retry.fallbackChains`, an ordered list for each role.
Check `omp usage` at the start of a long session and before changing routing.
Claude and Codex report 5-hour and 7-day windows; Cursor reports monthly usage.
Use `omp models --json` to choose selectable `provider/modelId` selectors; an unavailable slug breaks delegations that read the role.
A `:level` suffix overrides the failing turn's reasoning level; a bare fallback entry keeps it.

## Provider order and quota policy

Keep selected providers in this order in the roles, their fallback chains, and `modelProviderOrder`; a role's chain may omit providers:

1. Anthropic (Claude plan) — every role's configured primary.
2. OpenAI Codex — first fallback.
3. Cursor — Composer for cheap roles (`smol`, `commit`, `tiny`), after Codex.
4. API-key providers, such as Anthropic API credits or OpenRouter — in no chain.

Cursor subscription quota is not a reason to put it ahead of Anthropic or Codex.
On a Cursor model, omp lists `task`, `ask`, and the kit's tools only as dynamic tools: call them through `CallDynamicTool` (namespace `pi-agent`), never through a headless `omp -p`.
The starter chains leave Cursor Grok out: the retrospective found large uncached-input costs on Grok fallback.
A user who adds it puts `cursor/grok-4.7` last in every chain, and `cursor/grok-4.7-fast` after Composer for the cheap roles, and watches Cursor usage; the maintainer chose this on 2026-11-06.
When every eligible configured coding-plan route is depleted or unavailable, use the explicit terminal `retry.paidFallback: cursor/claude-opus-5-5` if this omp has it and it is enabled; otherwise report quota exhaustion.
Only the kit's runtime patch for the running omp version adds `retry.paidFallback`: after an omp upgrade with no matching patch, such as 19.7.1, `omp config get retry.paidFallback` answers "Unknown setting", and `retry.fallbackChains` is the only fallback omp applies.
Do not add OpenRouter or other metered providers.
Keep `retry.usageAwareFallback` enabled, `retry.usageReservePct: 0`, and `retry.usageReservePolicy: auto`.
The three providers use coding-plan quota; use eligible configured plans before paid Cursor.
Skip a provider only when it reports zero remaining quota; a plain API key or unknown usage remains eligible.
On quota exhaustion, try the next eligible entry in the same role's chain, then other configured chat-role primaries and fallback selectors in provider-priority order.
Do not search the unconfigured model catalog.
Do not select zero-quota routes as included funding.
The separate paid Cursor selector requires inspectable credentials, explicitly enabled usable on-demand funding, and no active account block.
Unknown quota or a positive reserve does not authorize paid fallback.
Keep `smol`, `tiny`, and `commit` cheap.
`judge` runs the `:auto` effort classifier that `default` and `task` use. Keep it on a chat model with quota: the built-in OpenRouter TypeSafe judge has no credits, and a failed judge does not fall back to chat models, so `:auto` silently runs every turn at `high`.
Paid fallback applies to main and task sessions, not auxiliary callers that only read fallback chains.
Recheck included plans at each prompt and return to restored quota even when the paid fallback was pinned.
Cursor has no per-request billing switch; this controls deliberate routing, not server-side overages from stale or unknown usage.

## Apply and verify

```sh
omp config set modelRoles '<json>'
omp config set retry.fallbackChains '<json>'
omp config get modelRoles
omp config get retry.fallbackChains
```

Change the whole setting value; dotted keys within these mappings are not supported.
Read back every changed setting, including `modelProviderOrder` or usage policy when changed.

Paid fallback is opt-in and requires explicit approval to incur Cursor on-demand charges.
The starter config does not enable it.
This setting requires the [patched OMP runtime](https://github.com/MaisonnatM/omp-agents/blob/main/docs/architecture/omp-modules.md); stock OMP does not support it.
Confirm that `omp config get retry.paidFallback` succeeds before enabling it, then read back the configured selector:

```sh
omp config set retry.paidFallback cursor/claude-opus-5-5
omp config get retry.paidFallback
```

## Role consumers

- `default`: the session model, memory phase 1, `design-critic`, `untrusted-reader`, and `security-reviewer`, which inherits because it has no model frontmatter.
- `smol`: `scout`, `sonic`, memory phase 2, and prewalk target.
- `slow`: `reviewer`.
- `task`: the bundled `task` agent.
- `plan`: plan mode, `thermonuclear-reviewer`, and `interface-reviewer`.
- `thermo_review`: `thermo-nuclear-code-quality-review`; keep it on the `plan` model so both thermonuclear agents grade alike.
  Keep both on Fable: blind replays of 19 past PR reviews on 2026-12-03 (Opus and Fable judges, order shuffled) picked Fable on 13 (Opus judge) and 14 (Fable judge) of 19 PRs, the judges agreeing on 17; Fable covered 55 to 56 of 75 fixed findings to Opus's 46, at $0.87 a review to Opus high's $0.36. Data: `~/.cache/omp-review-replay/results*.json`.
- `advisor`, `vision`, `commit`, `tiny`: advisor runtime, image turns, commit messages, and titles, memory, and auto-thinking.
- `judge`: the `:auto` effort classifier, unexpected-stop detection, and eval `judge()`.

The `council` agent reads no role: the council skill passes one model per provider on each spawn, which must appear both in `task.perCallModelAllow` and in `council.md`'s `model` list, and its Gemini Pro member spends Cursor quota with no fallback.

## Planner and worker agents

The session and `poteto-agent` plan, make design calls, debug, and review on the session's model; that stays the strongest model.
`poteto-worker` sets `model: anthropic/claude-sonnet-5-5:medium` in its frontmatter and reads no role: use it for editing tasks the planner fully specified, naming every file, the change in each, and the check that proves it done.
Keep work with an open design choice, an unknown bug cause, or a judgment call on `poteto-agent`; a worker that hits one stops and reports the question to the planner.
Its model has no fallback chain, so when Anthropic reports no quota left, run that task on `poteto-agent`.
Change its model with `task.agentModelOverrides` for `poteto-worker`, using a selector that `omp models --json` lists, and read the setting back.
