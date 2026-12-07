---
status: accepted
date: 2026-11-09
decision-makers: Maxence
governs:
  - web/components/new-session.tsx
supersedes: 2026-11-04-list-new-session-starters-in-the-composer-suggestion-list
---

# New session lists no starters

In the context of the New session page, which now draws a dithered retro grid behind its title and composer, facing Maxence's request to remove the starters listed under the composer, we chose to drop them and the code that ranked them.
The page reads as a title over the grid and an empty composer, accepting that common work such as **Run the dev server** or **Ship ENG-2722** must be typed or picked from the `/` menu.
A private draft still shows what ending it deletes under the composer.
