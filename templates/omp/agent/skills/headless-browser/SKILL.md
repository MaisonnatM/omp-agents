---
name: headless-browser
description: Pick and drive the headless page tools. Use before opening, reading, scraping, clicking through, or screenshotting a web page.
---

# Headless browser

## A local page

A page on `localhost` or `127.0.0.1`, such as a dev server you started, opens through a script that drives Playwright Chromium, which works whatever MCP servers are on: the `obscura` MCP browser refuses localhost, and the `chrome-devtools` MCP server can be turned off in `mcp.json`.

1. Start the server on a free port between 20000 and 39999, checked first with `lsof -nP -iTCP:<port> -sTCP:LISTEN || echo free`.
2. Screenshot with the repository's own script when it has one:
   - omp-agents: `bun scripts/smoke-server.ts --port <port>` serves this checkout on a fixture, then `bun scripts/browse.ts http://127.0.0.1:<port>/` signs in and refuses a server that no longer serves the checkout as it is now; restart the server after each edit.
     It writes the sign-in to `storage-state.json` beside the screenshot, for `--storage-state` below.
   - yampa: `.agents/skills/verify-yampa/SKILL.md` (`control-yampa browser`).
   - Any other repository: `bun ~/.omp/agent/scripts/screenshot.ts <url>`, with `--storage-state <file>` for a signed-in page.
   Both scripts take `--click <text>` and `--wait <text>` to reach a state, `--width` and `--height` (1920×1080 by default), and `--out <dir>`; they print the screenshot's path and the console errors and failed requests they saw.
3. `read` the screenshot after your last edit. A screenshot taken before that edit proves nothing about it.

For a before and after pair, take both with the same URL path, `--click`, `--wait`, `--width`, and `--height`, so they show the same state at the same size.
Take the before on the base branch: add a worktree of it with `python3 ~/.omp/agent/scripts/worktree-deps.py add <repo> <branch> <path> <base>`, which installs its dependencies, and in omp-agents run that worktree's own `scripts/smoke-server.ts` on a second free port and its own `scripts/browse.ts <url> --out <dir>`.
`bun ~/.omp/agent/scripts/measure-layout.ts <url> <selector>...` measures alignment and padding on the same page, signed in with the same `--storage-state`.

## A page on the internet

Read, scrape, or click through it with the `obscura` MCP tools (`mcp__obscura_browser_*`) when the session lists them, such as `browser_navigate` then `browser_markdown` or `browser_snapshot`: Obscura loads a page several times faster than Chrome in a tenth of the memory.
Screenshot it with `screenshot.ts` as above, since Obscura lays pages out with its own engine.

When the session lists the `chrome-devtools` MCP tools (`mcp__chrome_devtools_*`), they also open any page, local ones included, in headless Chrome on a throwaway profile.
Every page tool takes a `pageId` from `list_pages`, the first page being `1`; `resize_page` to 1920×1080 before screenshots, since Chrome starts at 800×600.
