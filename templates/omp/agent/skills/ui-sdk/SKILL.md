---
name: ui-sdk
description: Build with UI SDK (`@ui-sdk/*`): package, version, docs, theming. Use before building or restyling an app, prototype, artifact, or HTML page with components.
---

# UI SDK

UI SDK is shadcn / Vercel Labs' component library (`ui-sdk.dev`); your instructions say when to use it.

## Every project

- It is a beta: pin one exact version for every `@ui-sdk/*` package, and build from the docs shipped with that version, not memory.
- Theme by pointing the `--ui-*` tokens at the host's theme tokens (the app's theme, or the dashboard's variables for a page shown in the Artifacts tab) and styling the `data-slot` selectors; don't build a second token set.

## With a build step (React / Next.js)

- Use `@ui-sdk/react` and `@ui-sdk/core`, at the newest version the release-age gate allows.
- Read `node_modules/@ui-sdk/react/docs/llms.txt` first.
- Skip `@ui-sdk/core/web.css` in a repository that has shadcn/ui; it restyles shadcn's own parts.

## Without a build step (prototypes, artifacts, HTML pages)

- Use `@ui-sdk/web` from jsDelivr.
- Get the version from `https://data.jsdelivr.com/v1/packages/npm/@ui-sdk/web/resolved?specifier=latest`; everything else is under `https://cdn.jsdelivr.net/npm/@ui-sdk/web@<version>/`.
- Read `docs/components.md` there before building (`docs/llms.txt` if it is missing); it says how to load `browser/web.js` and `browser/web.css`.
  Read `docs/components/<name>.md` only for a component's examples.
- Components load when their tag first appears; wait for that before checking a page by screenshot.
