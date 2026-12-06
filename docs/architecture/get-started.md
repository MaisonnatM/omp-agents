# Get started

`web/app.tsx` mounts `GetStarted` once; the dialog is open at `#get-started`, under which `PageSwitch` draws the home or panes, and on its own over a vacant home until it is first closed.
Closing at `#get-started` returns to the panes; the dialog never opens on its own over a selected page, draft, or pane.
The provider count and any global live or past session suppress automatic onboarding and the bubble for an existing setup.
While those initial facts are unknown, neither the dialog nor the bubble appears, so a returning user sees no flash of onboarding.
Three keys are stored through `useStoredState`, deliberately absent from `PORTABLE_PREFERENCES`: `omp-agents.get-started-dismissed`, `omp-agents.get-started-minimized`, set when the dialog closes so a vacant home shows the bubble instead, and `omp-agents.get-started-step`, the step on screen.
There are no persisted completion flags; the rail's checks and each step's Next come from the live facts.

## Facts, not a controller

Every fact is an `Observation<T>` from `web/get-started-model.ts`: `known`, `unavailable` with why, or `checking` before its source answers.
Each polled store's entry becomes one through `observation()`, where a source's error takes precedence over its stale answer, so an unavailable check never appears done.

- `GET /api/readiness/starter-kit` calls `readStarterKitStatus` in `src/readiness.ts`.
  It reads native marketplace and user/project plugin registries through `src/omp/modules.ts`, takes known setting IDs from the loaded setting registry, and passes that snapshot to the installer's read-only `planStarterKit`.
  It never runs `omp config list`, whose `Settings.init` can migrate or write, nor a plugin command or installation.
  `keep` and `same` count as complete; every pending `create`, `update`, or `remove`, including an outdated file you never edited, a dropped kit file you never edited, settings, marketplace, and plugins, prevents completion.

## Desktop installation

The optional no-argument `DesktopBridge.installStarterKit` invokes `INSTALL_STARTER_KIT_CHANNEL`.
Main accepts it only from the dashboard window's main frame, with no arguments, and runs its fixed existing installer without `--force`.
The page receives `{ ok, message }` inline; the menu wraps the same operation in native dialogs.
An in-process promise shares an install already running; there is no cross-process lock or arbitrary-command bridge.

## Missing omp before the server exists

`src/omp/resolve.ts` resolves the installed package without a module-level lookup; `src/omp/install.ts` keeps the server's one resolved installation.
Only an absent/unresolved installation throws `OmpMissing` from `src/shared/startup.ts`.
Preflight maps that class alone to `OMP_MISSING_EXIT` (79).
Malformed manifests, permission failures, missing exports, runtime failures, and other startup errors keep the ordinary failure path and diagnostic output.
The desktop shell imports only the Node-safe startup contract, never the server or resolver.
