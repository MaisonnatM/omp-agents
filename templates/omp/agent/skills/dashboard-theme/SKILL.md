---
name: dashboard-theme
description: Make or change an omp agents dashboard theme, its colors and an animated backdrop. Use when the user asks for a dashboard theme, a new look, colors, or a background for the omp agents app.
---

# Dashboard theme

A dashboard theme recolors the omp agents app and can draw an animated backdrop behind its window.
Each theme is one directory in `~/.omp/agent/dashboard-themes/`, named with lowercase letters, digits, and hyphens, such as `aurora`.
The user picks it under Settings › Preferences › **Custom theme**; the page reads the directory again every few seconds, so your edits show on its own.

## Write the theme

1. Pick an id and create `~/.omp/agent/dashboard-themes/<id>/`.
2. Write `theme.json` there:

   ```json
   {
     "name": "Aurora",
     "dark": { "background": "#0d1020", "sidebar": "#080a16", "primary": "#7c9cff", "foreground": "#e6e9ff", "muted-foreground": "#8d93b8", "border": "rgb(255 255 255 / 0.08)" },
     "backdrop": "backdrop.svg",
     "glass": true
   }
   ```

   - `name`: what Settings lists.
   - `light`, `dark`: the colors of each scheme, at least one of them. A theme that sets only one pins the page to that scheme; one that sets both follows the user's **Theme** choice.
   - `backdrop`: optional, a file in the same directory: `.svg`, `.png`, `.jpg`, `.webp`, `.gif`, `.avif`, `.mp4`, `.webm`, `.m4v`, or `.mov`.
     It shows around the page panel, behind the sidebar and the window header, under a light wash of your `sidebar` color, scaled to cover the window.
   - `glass`: optional, `true` to frost the page panel so the backdrop also shows, blurred, behind the conversation.
3. Write the backdrop file, if any, beside it.
4. Tell the user to pick the theme in Settings › Preferences › **Custom theme**, unless it is already picked.

The color keys, each any CSS color without `url(`, quotes, or semicolons, such as `#1e1e2e`, `oklch(0.7 0.12 250)`, or `rgb(255 255 255 / 0.08)`:
`background`, `foreground`, `card`, `card-foreground`, `popover`, `popover-foreground`, `primary`, `primary-foreground`, `secondary`, `secondary-foreground`, `muted`, `muted-foreground`, `accent`, `accent-foreground`, `border`, `input`, `ring`, `sidebar`, `sidebar-foreground`, `sidebar-accent`, `sidebar-accent-foreground`, `success`, `warning`, `destructive`, `hover`, `active`, `selected`, `focus-ring`.
Keys you leave out keep the app's own color for that scheme.

## Make it readable

- Keep `foreground` on `background` at a contrast of 4.5:1 or more, and `sidebar-foreground` on the backdrop's busiest area under 40% of `sidebar`; keep the backdrop calm where the sidebar's text sits.
- `hover` and `active` are washes over a row, such as `rgb(255 255 255 / 0.05)`, not solid colors.
- Settings names a theme the server could not read, with why: fix that before you report done.

## Animate the backdrop

An SVG backdrop draws as an image: its CSS `@keyframes` and SMIL `<animate>` run, its scripts, links, and external files never do.

- Give it a `viewBox` and `preserveAspectRatio="xMidYMid slice"` so it fills any window.
- Keep motion slow, 20 seconds or more per loop, so it stays behind the work.
- Wrap the animation in `@media (prefers-reduced-motion: no-preference)` so a user who turned motion off sees it still.
- Keep it light: a few shapes with a blur filter, not thousands of nodes.

[examples/](examples/) holds two finished themes; copy one into `~/.omp/agent/dashboard-themes/` as a start.
