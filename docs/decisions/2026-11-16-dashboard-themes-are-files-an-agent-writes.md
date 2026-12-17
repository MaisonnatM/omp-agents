---
status: accepted
date: 2026-11-16
decision-makers: agent
governs:
  - src/themes.ts
  - src/shared/themes.ts
  - web/components/theme-backdrop.tsx
  - templates/omp/agent/skills/dashboard-theme/**
---

# Dashboard themes are files an agent writes

In the context of porting Claude Code desktop's custom themes, where a mod sets colors and an animated backdrop, facing an app with no plugin runtime of its own, we chose a theme as a directory in `~/.omp/agent/dashboard-themes/` with a `theme.json` of allowed color tokens and an optional backdrop file, written by an agent through the kit's `dashboard-theme` skill and picked in Settings › Preferences, over running theme code in the page and over a theme editor in Settings.
Asking any session for a look is the whole authoring flow, and we accept that the page polls the directory every few seconds while a theme is chosen.

## Context

Claude Code's mods call `$.theme.set` from TypeScript running in the app; this dashboard runs no third-party code in its page.
The directory sits under omp's agent directory because `/api/media` already serves images there and refuses the dashboard's own config directory, which holds the access token.

## Decision

- Colors are a fixed list of CSS custom properties, each value checked so it cannot leave its declaration or load a URL.
- A backdrop is an image or a video drawn as `<img>` or `<video>`, so an SVG's animation runs and its script never does.
- The backdrop shows around the page panel under a 40% wash of the sidebar color, as Claude Code's shows at the window's edges; `glass` frosts the page panel so it also shows, blurred, behind the conversation, and leaves the color tokens opaque for the surfaces that mask content.
- A theme with one scheme pins the page to it, as Claude Code's backdrop can override the color scheme.
- The chosen theme's id follows the user through preferences sync; the theme's files do not.

## Consequences

A machine without the chosen theme's directory draws the app's own colors until the theme is copied there.

## Confirmation

`src/themes.test.ts` shows a theme read only from its own directory, colors that could leave their CSS declaration refused, and broken themes named instead of drawn.
