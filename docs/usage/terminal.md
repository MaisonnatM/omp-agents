# Terminal

- The terminal is a panel under the panes, between the two sidebars, with a tab for each shell.
  **New terminal** in the [session details sidebar](session-details-sidebar.md)'s **+** menu opens it on a new shell, and **Run** on a command block in a conversation opens it on a new shell that runs that command; no button, command, or key shows or hides it.
  On macOS every Cmd shortcut works from inside the terminal, since a shell reads no Cmd key; on Linux and Windows every Ctrl key goes to the shell.
- Each tab runs your login shell (`$SHELL -l`) on the dashboard server, in the focused session's worktree, else its directory, else the sidebar's workspace, else your home directory.
  The tab is named by that directory; hover it for the full path.
  `+` opens another tab in the same place, and the shell gets neither the server's `PORT` nor `OMP_AGENTS_PARENT`, so a dev server it starts does not reach for the dashboard's port.
  A new tab shows **Starting shell…** until the server opens its shell.
  The server refuses a new shell in a directory that no longer exists, such as a removed worktree, and while 16 shells already run; that tab reads that the server hung up on it.
- A shell keeps running while the panel is hidden and across a page reload: the reloaded page reopens a tab for each shell with its last megabyte of output.
  A tab that is not showing keeps reading its shell's output and status, and draws it when you first open that tab.
  If the page cannot read which shells run, the panel says so with **Try again** and starts no shell, so a running shell is never left without its tab.
  It ends when you type `exit`, when the tab's × hangs up on it, or when the server stops; the last tab closing hides the panel.
  The close button spins until the tab closes, and closing a tab that still shows **Starting shell…** ends the shell the server opens for it.
  A tab whose server stopped reads **(disconnected)** until you close it.
- **Program status**: a program in the shell can show its status on its tab by printing an OSC 7501 sequence, such as `printf '\e]7501;state=%s:msg=%s\e\\' working "$(printf 'Syncing' | base64)"`.
  `state` is `idle`, `working`, `done`, `blocked`, or `error`; `msg` is base64 text, `progress` a percent while working or blocked, and `kind` (`permission`, `question`, or `auth`) says what a blocked program waits on.
  The tab shows an amber dot while the program is blocked or failed, a soft pulse while it works, and a blue dot once it is done, which goes away when you look at that tab; hover the tab to read the status, message, and progress.
  `state=clear` removes the status, and a shell that ends drops it; reports with an `id`, for a program's sub-tasks, leave the tab alone.
- **Program status from outside the terminal**: a script in another terminal, or CI on this computer, reports the same fields to the dashboard, which keeps each one under its `id`, such as `deploy` or `ci/web`, for a day after its last report.
  Send them with the token in `~/.config/omp-agents/program-status-token`, which the dashboard makes when it starts: `curl -X POST --data "state=working:id=deploy:msg=$(printf 'Syncing' | base64)" http://127.0.0.1:<port>/api/program-status -H "Authorization: Bearer $(cat ~/.config/omp-agents/program-status-token)"`.
  The body can also be JSON with a plain message, `{"id": "deploy", "state": "blocked", "kind": "question", "msg": "Ship it?", "app": "deployer"}`; `state=clear` removes the record.
  Only the computer's own address answers, a wrong token gets 404, and a body without an `id` or a valid `state` gets 400.
- Drag the panel's top edge, or focus it and press ↑ or ↓, to change its height; double-click the edge to reset it.
  Its height, and whether it shows, is saved in the app.
