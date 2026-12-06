# Terminal panel

The page mounts this panel under the panes and opens it only for the details sidebar's **New terminal**, through `requestNewTerminal` in `web/terminal-requests.ts`; nothing toggles it.
At most `MAX_TERMINALS` (16) shells run at once; `Terminals.open` refuses another until one exits, so a page cannot fork shells without bound.
A shell's pseudo-terminal closes once its output ends, because Bun otherwise frees it only at garbage collection, and macOS allows 511 on the whole machine.
  Text frames carry JSON control messages: the server sends `TerminalServerMsg`, `opened` with the `TerminalInfo` once and `exit` with the shell's code, then closes the socket; the page sends `TerminalClientMsg`, `resize` or `kill`, which `parseTerminalMsg` checks.
