# HTTP API: files, git, and conversations

`GET /api/system` answers the machine load, which Settings › Storage reads for the free disk space.
`memoryAvailable` is `kern.memorystatus_level`, the free percentage `memory_pressure` reports, of the physical memory on macOS, since `os.freemem()` counts only never-used pages there, and `os.freemem()` elsewhere.
`diskAvailable` and `diskTotal` come from `statfs` on the home directory: the blocks free to an unprivileged user and all the volume's blocks; on macOS the free figure leaves out purgeable space, which Finder counts.

`GET /api/file?path=<absolute path>` answers a text file for the page's file dialog.
The file's real path, after symlinks, must end in one of `TEXT_FILE_EXTENSIONS`, so a link named `notes.md` cannot reach a key file.
It must also lie outside the directories that hold sign-ins and config, `DENIED_DIRS` in `src/local-file.ts`, compared by their real paths, or the route answers 403: omp-agents' own directory, which holds the access token, omp's agent directory, but for its Markdown, such as `AGENTS.md` and skills, and its images and videos, and the sign-in directories of the CLIs agents run, `~/.config/gh`, `~/.config/gcloud`, `~/.aws`, `~/.docker`, `~/.kube`, `~/.ssh`, and `~/.gnupg`.
It reads the first `MAX_TEXT_FILE_BYTES` (1 MB) and answers 415 when those bytes are not UTF-8.
`GET /api/media?path=<absolute path>` serves an image or video that agent text names, with the same lookup, path, real-path extension, and `DENIED_DIRS` checks as `GET /api/file`.
It sends `Cache-Control: private, no-cache`, since a file can change under the same path, and `Content-Security-Policy: sandbox; default-src 'none'`, so an SVG opened at that address runs no script on the page's origin.

`GET /api/changes/file?session=<session id>&path=<path>` computes the changes list again and answers 404 for a path the list does not hold, so it reads no file the session and its checkout did not change, and passes the path with `--literal-pathspecs`, so a name such as `app/[id]/page.tsx` is not a glob.

`GET /api/conversations?q=<words>` waits for the transcript reads asked for so far, then reads nothing itself; the page leaves out the sessions the sidebar hides and lists the first 30.
