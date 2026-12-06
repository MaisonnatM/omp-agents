# Coding standards

Every change meets [Every change](#every-change).
Then read the section for the work: [Changelog](#changelog), [Tests and lint](#tests-and-lint), [omp imports](#omp-imports), [omp internals](#omp-internals), [Markdown](#markdown), or [Template sync](#template-sync).

## Every change

- Keep each pull request to one change, and explain why it is needed.
- Add or update tests for behavior you change.
- Update `docs/usage/` when the interface changes, `docs/architecture/` when the server or a protocol changes, and the [Interface map](docs/code-layout.md#interface-map) when a part of the screen moves to another component; `src/docs.test.ts` checks each new page is linked from its index.
  The README holds only features, installation, and configuration.
- Look a feature up in `docs/usage/` by the words the page shows, such as a button's or a tab's label, rather than by a code identifier, which the interface docs rarely name.
- Bump the tested omp and Bun versions at all their pins together; `src/pins.test.ts` lists the pins and fails when they disagree.
  Check a new omp release with `bun run omp-release` and the [omp release skill](.agents/skills/omp-release/SKILL.md) before you bump it.
- A change to a file that [`.omp/review-paths`](.omp/review-paths) matches needs the thermonuclear review before it ships; add a file there when it becomes a shared contract or a central file.
- A change to a file that [`.omp/ui-paths`](.omp/ui-paths) matches needs the interface review before the thermonuclear one.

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

## Tests and lint

A test that already exists guards behavior, so change or delete one only when that behavior changed on purpose, never to make a failing check pass.
When the same mistake shows up a second time, turn it into a rule rather than writing the lesson down again: use a Biome rule when one catches it, otherwise write a rule under `scripts/lint/rules/`.
Then point the lesson's line in `LEARNINGS.md` at the rule.

## omp imports

Import omp's code instead of reimplementing a protocol or file format.
Import omp's modules only from `src/omp/`, and only through `src/omp/modules.ts`; the one exception is `src/keeper.ts`, which imports the RPC frame module by the path `modules.ts` gives it.

## omp internals

Read omp's docs before its source: `omp://rpc.md` (RPC frames and commands), `omp://session.md` (session file format), `omp://collab.md`, and `omp://extensions.md`.
Then read [omp modules](docs/architecture/omp-modules.md), which lists the source files this app uses.
After you read omp's source to learn a subsystem, add its files and the exports you used there, so the next agent starts there.

## Markdown

Write every Markdown file with one sentence per line.
Tools that read a doc cut a line at 768 characters, and an edit that copies the cut line back writes the truncation mark `…` into the file.

## Template sync

After you edit an installed file under `~/.omp/agent/` that `templates/omp/` also holds, copy it into the matching file under `templates/omp/agent/` or `templates/omp/maintainer/`, whichever holds it.
