---
name: screen-states
description: Find and fix screens that only work on the happy path. Use when asked to harden an app's screens, check its loading, empty, error, or long-text states, or find happy-path debt.
---

# Screen states

Agents build for the demo, where data loads fast and nothing fails.
This skill pays off that happy-path debt one component at a time, keeping the design as it is.

## Steps

1. List every screen and the components on it from the app's routes and components folders.
   Done when each screen has its components named.
2. For each component, check the states below against the code, and render the real component in each state that the code does not clearly handle.
   Done when every component has a pass, fail, or not-applicable mark for every state, each fail backed by what you saw.
3. Fix each fail in the smallest change that uses the app's existing components and tokens for loading, empty, and error states.
   Fix only what you reproduced; a state you could not make fail stays as it is.
4. Render each fixed state again and screenshot it at the widths the app supports.
5. Report by file: the state that broke, how it behaved before, and how it behaves now.

## States

- Loading: data arrives slowly, or a part of it arrives first.
- Empty: a list, a table, a search, or a filter returns nothing.
- Error: the request fails, times out, or returns a shape the screen does not expect.
- Long content: a 200-character name, a word with no spaces, emoji, a number in the millions, many rows.
- Narrow: the smallest window or screen width the app supports, and the browser zoomed to 200%.
- Repeated actions: a double click on a button that sends something, and a click while the last one is still running.
- Permissions: a signed-out visitor or a user without access opens the screen's address directly.

A UI change still goes through `skill://design-workflow` for references and screenshots.
