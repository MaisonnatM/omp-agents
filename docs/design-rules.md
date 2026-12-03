# Design rules

Every agent reads this file before it changes what a screen in `web/` shows.
A model asked for "clean" or "modern" fills the gap with the average interface it has seen, so these rules replace taste words with decisions.
Most of them are bans: each line here is something that went wrong once.
`bun run lint` enforces the ones a script can see, through the `ui-slop` rule (`scripts/lint/rules/ui-slop.ts`); the rest need your judgment and the design critic's.
A line that only looks like a ban, such as a gradient that cuts a shape, goes under a `// ui-slop-ignore: <reason>` comment.

## Start from what exists

- Build from UI SDK primitives and the app's own components, never from a blank file; `docs/code-layout.md` maps them.
- Copy the nearest sibling screen's spacing, header, and empty state before you invent one.
- Hover text is the app's `Tooltip` (`web/components/ui/tooltip.tsx`), never a native `title=` on an element; an iframe's `title` names it for screen readers and stays. Lint.

## Type

- Two weights only: regular (`font-normal`, 400) and medium (`font-medium`, 500); titles get medium. Lint.
- Sentence case for every label, title, and button. No all-caps text and no wide letter-spacing (`uppercase`, `tracking-wide`). Lint.
- No eyebrow label: a small line above a heading that repeats or categorizes it.
- Sizes come from the existing scale (`text-2xs` to `text-2xl`); no one-off pixel sizes for a heading.

## Color

- Colors come from the theme tokens in `web/globals.css`, such as `bg-muted`, `text-muted-foreground`, `border-border`; never a raw hex value or a Tailwind palette hue such as `text-red-600` or `bg-black`. Lint.
- A status takes its token: `destructive`, `warning`, `success`, or `info` for running and informational blue, each with a `-foreground` text grade; the dark layer under media and behind a dialog is `scrim`, with `on-scrim` on it.
- Surfaces stay neutral. The primary color shows only what is active, selected, or the one main action.
- No gradients and no glow. Lint for gradients.
- Only the theme token sheets, the animated backgrounds, the terminal palette, and brand logos may hold raw colors; the lint rule exempts those files.

## Shape and depth

- Shadows only on things that float above the page: popovers, menus, dialogs, toasts.
- No card inside a card.
- No icon in a tinted rounded box or circle; an icon sits on the surface.
- No colored bar on the left edge of a selected row; selection uses `bg-accent`.
- No icon beside every label; an icon earns its place when it is the only quick way to tell items apart.

## Content

- No numbered list markers like 01, 02, 03 for lists that have no order.
- No green check in a circle for every status; a status is a word, with color only when it needs attention.
  Exception: the Inbox gives each status badge its own hue, as the user asked, so its kinds tell apart at a glance; the urgent ones take Badge's `emphasis="strong"`.
- No placeholder logo made of a letter in a rounded square; use the real avatar or nothing.
- No subtitle that restates the heading, and no badge nobody asked for.

## Motion

- Interface motion lasts at most 300ms; exits are faster than entries. Lint for durations over 300ms.
- No bounce and no overshoot. Lint for `animate-bounce`.
- No staggered entrance for lists.
- A highlight moved by the keyboard jumps instantly; only the mouse gets a glide.
- Everything animated respects `motion-reduce`.

## Before you say done

- Screenshot the changed screen beside a sibling screen, in light and dark, as the design workflow skill says, and check it against this file.
- Then cut: remove the extra subtitle, the second shadow, the decorative icon.
- Add a line here when a new mistake shows up twice, and make it a lint check when a script can see it.
