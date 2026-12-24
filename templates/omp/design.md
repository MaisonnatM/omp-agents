# Design tools of the starter kit

What an agent uses when it changes a screen; the [README](README.md) lists the rest of the kit.

- `agents/design-critic.md`: a read-only reviewer that the `design-workflow` skill spawns on a UI change it did not build; it screenshots each page and state next to the app's sibling screens and lists every visible bug with pixel measurements, on the `default` role's model.
- `agents/taste-judge.md`: a read-only reviewer that says pass or fail on how an open UI ask looks before you see it, by the project's design guide and the screens you accepted and rejected there, on the `default` role's model.
- `extensions/taste-judge.ts`, with `extensions/taste-judge/references.ts`: refuses to start the `taste-judge` agent until its assignment names a design reference the session looked at, what it borrows, and what it adapts.
- `skills/framing/SKILL.md`: on a request that leaves the direction open, visual or not, checks the base first (a character's skeleton, a screen's structure, a feature's data model), says when it should be redone, and records the sources you name and the ideas you reject.
- `agents/objector.md`: a read-only reviewer the `framing` skill spawns once on a big subject; it returns the one objection that would make the work useless, or none.
- `scripts/design-guide.ts`: `show` prints a project's design guide, `.omp/design/guide.md`, with your sources and the screens you accepted and rejected; `add` records a new verdict with its screenshot and your words, and `source` a site or image you named as a model, once.
  Each project has its own guide; one git does not track is shared by every worktree of the repository.
- `scripts/near-misses.ts`: finds the edges that miss each other by a few pixels, which `scripts/screenshot.ts` lists under every screenshot.
- `skills/design-workflow/SKILL.md`: the steps `AGENTS.md` sends every UI change through: the project's design guide and references before the first edit, five structurally different variants for a structural ask, one finished piece before the rest, a screenshot check every round, the `taste-judge` agent on an open ask, and the `design-critic` agent once the user approves the direction.
