# Coding standards

## Changelog

`CHANGELOG.md` is what the header's What's new lists, so every change that reaches `main` adds lines to it.
Put them in the top day section, `## YYYY-MM-DD` for today, and add that heading above the others when it is missing.
`bun run lint` checks each line's format: one `- ` bullet in plain text, ending with a period, with no backticks, links, numbers like `#123`, or file paths.
Only those bullets under a day heading show; the title and the prose under it do not.

- Write for someone who uses the dashboard but doesn't code.
  Say what they can now do or see, or what got better or was fixed: "You can …", "The Routines tab now …", "Fixed: …".
- Name things by the words on screen, such as a button's label or a tab's name, never by a function, API, commit, or branch.
- Use no jargon, such as "endpoint", "socket", "refactor", "typecheck", "migration", "props", or "worktree", unless the screen shows that word.
- Write short sentences, one idea per line.
- Work nobody notices, such as tests, agent docs, or internal cleanup, still gets one line that starts "Behind the scenes:" and names the benefit.

## omp imports

Import omp's code instead of reimplementing a protocol or file format.
Import omp's modules only from `src/omp/`, and only through `src/omp/modules.ts`; the one exception is `src/keeper.ts`, which imports the RPC frame module by the path `modules.ts` gives it.

## Template sync

After you edit an installed file under `~/.omp/agent/` that `templates/omp/` also holds, copy it into the matching file under `templates/omp/agent/` or `templates/omp/maintainer/`, whichever holds it.
