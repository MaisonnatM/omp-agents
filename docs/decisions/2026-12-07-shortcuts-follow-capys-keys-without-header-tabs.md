---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - web/shortcuts.ts
supersedes:
  - 2026-11-13-shortcuts-follow-capys-keys
  - 2026-11-13-cmd-w-closes-the-tab
---

# Shortcuts follow Capy's keys, without the header tabs' keys

In the context of the dashboard's keyboard shortcuts, facing records that still bound keys to header tabs [the main content no longer has](2026-11-27-the-main-content-has-no-tabs.md) and said no old key survives while Cmd+N starts a session again, we chose to keep Capy's key for every action both apps still share and to leave the tab keys unbound, over moving other actions onto the freed keys, so a hand that moves between the two apps presses the same key, accepting that Cmd+W, Cmd+T, and Cmd+1 through Cmd+9 do nothing here and that New session keeps two keys.

## Consequences

- Alt+1 through Alt+9 open the sidebar's sessions in the order it lists them.
- Cmd+Shift+O and Cmd+N start a session anywhere, and S does outside text fields; Cmd+N came back as a deliberate alias on 2026-12-07.
- Cmd+. stops the turn, Cmd+/ attaches files, Cmd+Shift+B shows the details sidebar, Cmd+Shift+L opens its Browser tab, Cmd+Shift+G its Overview tab, and Cmd+, Settings.
- Alt+M is unbound since 2026-12-28, when dictation was removed.
- Cmd+W, Cmd+T, Cmd+Shift+T, Cmd+Alt+W, Ctrl+Tab, Ctrl+Shift+Tab, and Cmd+1 through Cmd+9 are unbound; Cmd+W no longer ends a session either, and the window menu keeps Close Window on Cmd+Shift+W.
- The page rows keep their commands in the command menu and their G pairs.

## Confirmation

`web/shortcuts.test.ts` checks each key on macOS and elsewhere, including both New session keys.

## Revisit when

Capy changes a key, or a freed key earns an action of its own.
