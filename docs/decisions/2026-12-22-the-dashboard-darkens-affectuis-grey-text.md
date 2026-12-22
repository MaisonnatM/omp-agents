---
status: accepted
date: 2026-12-22
decision-makers: Maxence Maisonnat
supersedes:
  - 2026-11-16-the-dashboard-wears-affectuis-clean-tokens
governs:
  - web/affectui-tokens.css
  - web/globals.css
---

# The dashboard darkens affectUI's grey text

In the context of a dashboard that wears affectUI's Clean tokens, facing small grey text that measured 2.2:1 to 3.4:1 in light and 2.9:1 to 4.6:1 in dark, we chose to keep every Clean token except the grey text, which `web/globals.css` sets itself, over keeping affectUI's grey and over editing the copied tokens.
Small grey text now reads at 4.5:1 or more on every fill, and we accept a grey that no longer matches affectUI's own apps.

## Context

[The Clean tokens record](2026-11-16-the-dashboard-wears-affectuis-clean-tokens.md) accepted a lighter grey text and named a contrast complaint as a reason to come back to it.
A contrast measurement on 2026-12-22 found the grey failing WCAG AA's 4.5:1 for small text on every light surface, and on the sidebar, badges, and selected rows in dark.
Text that also faded that grey, such as a sidebar section's name or a tool's count, measured as low as 2.2:1.

## Options considered

- Keep affectUI's grey: one palette with affectUI, but the ages, counts, and hints on every screen stay hard to read.
- Edit `--aui-muted` in `web/affectui-tokens.css`: no second value, but the next copy of affectUI's tokens would undo it.
- Set `--muted-foreground` in `web/globals.css`: chosen, one value per mode that a new copy of the tokens leaves alone.

## Consequences

- `--muted-foreground` is black at 60% in light and white at 60% in dark, which stays above 4.5:1 on `--background`, `--sidebar`, `--accent`, and `--sidebar-accent`.
- Text takes `text-muted-foreground` whole; only an icon, a dot, or a separator fades it, as `text-muted-foreground/60`.
- Every other color, radius, shadow, and font token still points at affectUI's Clean value: the near-black primary, the subtle-wash fills written as opaque hex by `scripts/theme-fills.ts`, the status hues with their `-foreground` text grades, two shadow depths, radii of 5, 7, and 10 px, and the Latin subset of Inter Variable.
- Hard-coded palette classes and the syntax highlighting colors keep their own colors.

## Confirmation

A headless browser measured every visible grey text on the Board, Inbox, Pull requests, Routines, Settings, Notifications, Modules, and two conversations, in light and dark, against the fill under it, before and after the change.
`scripts/theme-fills.test.ts` checks that the opaque fills still match affectUI's tokens.

## Revisit when

- affectUI darkens its own grey to 4.5:1 or more, which would make the separate value needless.
- A new fill darker than `--sidebar-accent` carries grey text.
