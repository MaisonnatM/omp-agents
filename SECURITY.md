# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem.
Report it privately through [GitHub's vulnerability reporting](https://github.com/MaisonnatM/omp-agents/security/advisories/new) and include the steps to reproduce it, the affected version or commit, and its impact.
Expect an acknowledgement within a week.

Only the latest commit on `main` receives fixes.

## Threat model

A control link gives full control of the session.
Anyone who holds it can read the whole conversation, prompt the agent, and message its subagents.
The agent runs tools on your machine.
The dashboard treats it that way:

- The server listens on `127.0.0.1` only.
- Links and room keys exist only in server memory, inside the function that opens the room.
  The server never writes them to disk, never logs them, and never sends them to the page.
- The page names a past session by its id and a subagent by the id its host registered.
  The server reads only files from omp's own session listing, the paths omp reports over RPC, and subagent files under those sessions' directories.
  The settings endpoints read and write only the files that omp's discovery reports for the workspace, and their `cwd` must be a directory that a live or saved session ran in.
  The exception is `GET /api/file`, which the file dialog reads: it takes any absolute path, but answers only a regular file whose real path, after symlinks, ends in a text extension such as `.md` or `.tsv`, at most its first 1 MB, and only when that is UTF-8.
  The access token file has no extension, so this route cannot read it, nor an SSH key or a `.env` file.
- Every `/api/` route and the WebSocket need the access token.
  It is 32 random bytes, kept in `~/.config/omp-agents/token` (`$XDG_CONFIG_HOME/omp-agents/token` when that is set).
  The server creates the file with mode `0600` in a directory of mode `0700`, so only your account can read it.
  A token file that other accounts could read may already be known, so the server replaces it with a new token rather than trust it.
  The token survives restarts.
  To rotate the token, delete the file and restart the server.
  A routine's webhook, `POST /api/routines/<id>/hook/<token>`, is one exception: it needs that routine's own webhook token, 32 random bytes in its address, compared in constant time, and answers only at the loopback address, not Phone access's.
  `POST /api/program-status` is the other: it needs the program status token, 32 random bytes in `program-status-token` beside the access token file, mode 0600, sent as `Authorization: Bearer`, compared in constant time, and answers only at the loopback address; it only records a status, which the pages show.
- Only the desktop app's window receives the token, and no address carries it: the server prints none, and `/?token=` signs nothing in.
  The window's preload asks the main process for it over a synchronous IPC message, and the main process answers only the window's own dashboard frame, with the token and the media key, which the preload writes into the dashboard origin's `localStorage` before the page's scripts run.
  `localStorage` belongs to one origin, scheme, host, and port, so no page on another port can read it.
  A cookie would not do: browsers send a `127.0.0.1` cookie to every port of that host, where any other program could log it.
  The server deletes the cookie that older versions set.
- The page sends the token as an `Authorization: Bearer` header, and the WebSocket sends it as the subprotocol `bearer.<token>`, since a browser's socket can send no header.
  The server answers the socket with its own subprotocol, so the token never comes back in the handshake.
  Without it, `/api/` answers a 401 JSON error, the WebSocket upgrade is refused, and the page says to open the omp agents app.
- An image, a video, or the mail frame sends no header, so the page adds a media key to their addresses as `?key=`.
  The key is an HMAC of the token, which opens only the routes that serve such media, and the token cannot be worked back from it.
- `/` and the page's scripts and styles need no token: they hold no data, and read everything through the API.
  A browser tab on the dashboard's address gets that page with no token, so it reads nothing and says to open the omp agents app.
  The server still refuses them under another `Host`, and refuses the scripts and styles to another site.
- The desktop app checks who answers on the port before it sends the token there.
  It asks `GET /api/hello` with a random nonce, and only a server that holds the token can answer with the HMAC of the token, the port, and that nonce.
- On top of the token, every request must name `127.0.0.1:<port>` or `localhost:<port>` as its `Host`, so DNS rebinding does not get around the checks.
  The WebSocket and the writes also need an `Origin` that matches it, and the writes require a `Content-Type: application/json` body, which a cross-site form cannot send.
  Every `/api/` request, reads included, is refused when its `Sec-Fetch-Site` header is present and not `same-origin`, so a page on another site cannot make your browser look up your pull requests or models.
- Session addresses such as `http://127.0.0.1:<port>/#session/<session id>` carry no token.
  In the desktop window one opens the session, since the page reads the token from its own `localStorage`; a browser tab that opens one says to open the omp agents app.
- Agent text cannot load remote images: Markdown images in transcripts render as links unless they are `data:` URLs, so a prompt-injected reply cannot send data out through an image URL.
  Text from GitHub keeps images only from GitHub's own image hosts.
  The page's `Content-Security-Policy` limits scripts, connections, and workers to the dashboard itself, and images to the dashboard, `data:`, `blob:`, and those GitHub hosts.
  Frames load only from the dashboard and from `https://www.youtube-nocookie.com`, for the Sport page's exercise demos, which load only once you press play.
- The token stops web pages and other user accounts, not a program that runs as you: it can read the token file, and it can read your omp files itself.
  Run the dashboard only on a machine that you alone use, and do not expose the port through a tunnel or a proxy.
  A program of another account that listens on the dashboard's port while the dashboard is down can serve a page that reads the origin's `localStorage`.
  The desktop app checks with `GET /api/hello` that the server holds the token before its window first loads the page, but a reload while the server is down would load that program's page, so on a shared machine do not reload the window then.
