---
name: ect
description: Complete a request whose examples stand for a whole set. Use when the user writes "ect", "etc.", "...", "like X, Y", "same for", or names a few instances of a category.
---

# ect

The user's examples are a sample. The ask is the whole set they came from, plus the sibling dimensions he would name next time. Past misses he had to send back: "didn't add pr's, linear ... ect ?", "the cursor should be also on the whole card not only title ect...", "check the width and height ect...", "stop showing #3, #3 await ect...".

## Steps

1. **Name the set.** Write one line: "<examples> are members of <set>". Go one level up from the examples, never two: "PRs, Linear" → every external source the feature reads; not every feature in the app. Done when the set has a name a grep can target.
2. **Enumerate it from the source of truth.** List members from the code or data, never from memory: the registry, type union, route list, config file, component's call sites, the data file the tabs come from. Done when every member carries the file or command that proves it exists.
3. **Add the sibling dimensions** the examples imply but the user did not name. Use the table below for the kind of thing; each row's items are candidates, kept only when they apply here.
4. **Fence the scope.** A candidate from a different set goes on an "outside this ask" line, not into the work.
5. **Do the work on every member.** Done when each member is covered or excluded with a one-line reason.

## Siblings by kind

|Kind|Siblings to check|
|---|---|
|UI element|hover, focus, active, disabled, loading, empty, error, long text; whole hit area and cursor, not only the label; every screen and size showing it; light and dark|
|Measurement|width, height, aspect ratio, padding, baseline, alignment against neighbours, every breakpoint|
|Access path|every way the same item is reached: full URL, shorthand (`pr://N`), CLI (`gh`), API by ID or search, results that only name it|
|Data source|every integration and store of the same role (GitHub PRs, Linear, Slack, sessions, routines), past and live data|
|Identity or name|spelling variants, handles, emails, slugs, other languages and accents|
|Copy or visible info|every place the same internal ID, count, debug label, or jargon shows to a user|
|Repository or Workspace|the other repositories and Workspaces running the same code or rule|
|Category list|the full list from its data, never the few named|

## Reply

One line before the results: **Covered set:** the named set, its member count, and the members added beyond the user's examples. Then the "outside this ask" line when it has content.
