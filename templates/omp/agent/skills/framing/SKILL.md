---
name: framing
description: Check the base of an open request before building on it, and call an objector on a big one. Use when a request leaves the direction open, such as "improve", "rework", "make it better", "make 5 protos", a new feature, character, screen, or data model, or when a second fix in a row lands on the same thing.
---

# Framing

A request is **precise** when it names the change and its target: do it directly and leave this skill.
It is **open** when it leaves the direction to you, even when it names one symptom, such as "the walk looks cheap".
On an open request the base comes first: this overrides any rule that prefers the smallest change or keeps what exists.

## 1. Check the base

Look at the thing itself (the file, the screen, the numbers), never only at the request.
Read earlier verdicts first: `bun ~/.omp/agent/scripts/design-guide.ts show` for a look, `project_memory` and the decision records for the rest.
Then answer the question of its kind, with one measured or seen fact:

|Kind|The base that makes the rest useless when wrong|
|---|---|
|Character, creature|Skeleton and proportions: were its bones built for this body and this pose, or inherited from another? Head, arms, legs, and feet against the height, compared with the reference|
|3D object, place|Scale against a person, silhouette from the player's distance|
|New game|What the player does from second to second, and through which view, first or third person: ask for each one the request leaves out|
|Screen, page section|Structure: the one thing it must show, what the eye meets first, whether it should exist|
|Illustration, animation|The idea: what true, specific thing it shows; for motion, the poses before the curves|
|Code, feature|Data model: who owns each fact, which states are possible, what happens on a second write|
|Performance|The measurement: where the time goes, before any fix|
|Text, plan|The one thing the reader must decide or do|

For another kind, name the choice that every later step depends on, and check that.

A cause an earlier decision fixed is still a cause: say that the decision is what blocks the result.

Done when you can say "the base is sound" or "the base is wrong", with the fact that shows it.

## 2. Say it, then build

Before the first edit, write at most four short lines in the user's language:

- **What you ask:** the request in the trade's own terms, with the term explained in a few words.
- **The base:** sound or wrong, with the fact. When it is wrong, propose to redo it before any retouch.
- **Direction:** the one you defend, with the source you opened for it.
- **Missing:** what you don't know, only when it would change the direction.

Then go on.
Stop for an answer only when `APPEND_SYSTEM.md`'s question rules call for one, such as redoing a base the user had approved.
A request for several variants keeps its count: the check decides what they all rest on, and each takes a different direction.

## 3. Call the objector on a big one

A subject is big when others will build on it and undoing it costs more than a day: a data model or saved format, a character's skeleton, an app's navigation, a project plan of several sessions, or anything paid or public.
Spawn `task` with `agent: "objector"` once, before building.
Give it the request in the user's words, your direction, and the paths to look at, and leave out your doubts and your reasons.
It answers `NO OBJECTION` or one objection.
Check its evidence yourself: change the direction when it holds, and show the user that one objection in a sentence with what you did about it; say nothing when it doesn't hold or there is none.

## 4. Remember

Record these at once, without asking:

- A site, app, or image the user names as a model: `design-guide.ts source --url <address or image> --name <name> --likes <what he likes in it>`. It skips one already there.
- A rejected or accepted look: `design-guide.ts add`, as `design-workflow` says.
- A rejected idea that is not visual: `project_memory`, a `lesson` with his words and the reason.

When he gave no reason, write your best guess and mark it: `--guess` on the script, "(guess)" in a memory.
A guess never rules out a direction by itself.
