---
name: overnight-queue
description: Queue the day's safe leftover work as Board tasks to run overnight. Use when a routine or the user asks for an overnight queue, or what can run while they sleep.
---

# Overnight queue

Quota left at the end of the day is wasted by morning.
This skill picks a few tasks from the day that are safe to run unwatched and posts each as a Board task, so a session works on it overnight and the user reviews the branch in the morning.

## Steps

1. Read the day in the current Workspace: its sessions with eval's `archive`, the landings on the default branch, and the Board's open tasks.
   Done when you have a list of candidate tasks the day's work left, each with the session or landing it came from.
2. Keep only tasks that pass all of these:
   - Undoable: the work stays on its own branch; nothing lands, deploys, pushes to `main`, or touches production data.
   - Checkable: a test, a typecheck, a lint rule, or a screenshot shows it done without the user.
   - Settled: the user already chose the direction; nothing waits on a design or product decision.
   - Bounded: one session can finish it.
3. Pick three to five, most useful first, and drop any that a Board task already covers.
4. Post each with `board post`: a title saying what to do, and text naming the files, the check that proves it done, and the line "Overnight: commit on the branch and mark done; do not land."
5. Mark this run done with one line per posted task, or `--quiet` when nothing passed step 2.

## Running it every evening

Set it up as a Workspace routine with `save_routine`: a weekly schedule on the user's chosen days and time, such as 22:00, and the prompt "Follow skill://overnight-queue."
A new routine is saved disabled unless the user asks to turn it on.
