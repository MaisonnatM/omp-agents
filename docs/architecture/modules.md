# Modules

A module is a feature the core runs without naming it, such as Sport.
Its whole wiring sits behind two definitions, one for the server and one for the page.
The core lists the modules in two registries and iterates them, so no hub file names a module.

## The module list

The list is fixed when the code is built.
There is no runtime plugin loading and no dynamic import.

## The page half

The page half is split in three files so that the pure registry never imports React components.
`web/modules.ts` holds the contract and the list, the module's `module.ts` holds its definition, and `web/components/module-views.tsx` maps each id to its `Page` and `Nav` components.

## Turning a module off

On the server, `moduleJoins` gives what a new session joins with, less the joins of the modules the server's preferences turn off.
`Dashboard.#joinFor` calls it for every session it starts, so a session already running keeps the tool it joined with.
A module whose turning off changes more, such as Sport's join, says so in its page definition's `offNote`, which its row shows.

## Adding a module

Removing a module is removing those entries and the module's files.
A module's saved data, addresses, localStorage keys, and control ids keep its id, so they never move when the module does.

Settings › Modules starts this work but does not do it, because a module is code.
**New module**, **Edit**, and **Delete** build a request with `web/module-prompts.ts`, append it to the New conversation draft, and open that draft in the checkout `ServedBuild.source` from `GET /api/dashboard/build` names, so the user reviews the request and sends it.
**Delete** also turns the module off at once.
A packaged app serves a prebuilt page with no checkout, so `source` is `null` and the page hides the three actions.
