# Preferences

The page's choices that describe the user rather than the machine follow the user through [Settings sync](settings-sync.md), so the server keeps them, and each page keeps its localStorage as the copy it paints from first.
The portable keys are `PORTABLE_PREFERENCES` in `src/shared/preferences.ts`.
Every other key stays on its machine: widths, splits, open panels, folds, drafts, caches, the command palette's frecency, the last merge method and team, and the pull requests already seen.
`seed` hands the server every portable key the page holds, and `applyPreference` takes it only while the server holds none, so the first page to connect after an upgrade wins and a later seed changes nothing.
A change made while the socket is closed reaches no server, and the snapshot the next socket brings replaces it.
