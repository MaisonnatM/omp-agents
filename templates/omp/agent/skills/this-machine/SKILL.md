---
name: this-machine
description: Run servers, builds, tests, and long jobs on this Mac. Use before starting a server or listener, running a build, tests, a browser run, or anything over 10 minutes, editing a shell script that is running, and when a signed commit times out.
---

# This machine

## Servers

- A server, dev server, or other listener you start never takes a default port, such as 3000, 3001, 4200, 4317, 5000, 5173, 8000, or 8080: the user's own servers and other sessions run there.
- Use the port range the repository's docs name; otherwise pick a random port between 20000 and 39999 and check it is free with `lsof -nP -iTCP:<port> -sTCP:LISTEN || echo free` first: `lsof` exits 1 when nothing listens, and `free` marks that as the expected answer.
- Pass the port through the tool's port flag or `PORT`, and point every browser, curl, and proxy call at it.
- To restart a server on the same port, stop the old one in a call of its own first: a call with `ready.port` checks that the port is free before its command runs, so a `pkill` inside that command comes too late.
- When you tell the user about a server you started, write its full URL, such as `http://localhost:24816/settings`, never only the port.

## Builds, tests, and browser runs

- Run every build, test suite, and browser run as `python3 ~/.omp/agent/scripts/heavy.py <command>`: it waits for one of the machine's shared slots, so give the call a longer timeout.
- `timeout` exists only inside omp's `bash` and in what `heavy.py` runs, since macOS has no such program: a script file, `caffeinate`, or `nohup` cannot start it, and the results you then read are an earlier run's. Put it first, as in `timeout 600 caffeinate -is <command>`, or run the script through `heavy.py`.
- Locally run only the tests your change affects (`vitest --changed origin/main` or the named files); full suites run in CI.
- Never raise vitest's `--testTimeout` or `--hookTimeout`: a broken test then holds CPU for the whole timeout. Rerun a test that timed out under load alone.
- On battery or with the lid closed, the Mac sleeps despite `caffeinate`. Run anything over 10 minutes under `caffeinate -is`, start each of its tasks only once `pmset -g batt` shows `AC Power`, and make it resumable: a rerun skips the tasks already recorded.
- When the user leaves you to work alone for hours, run `pmset -g batt` first and before each long build. On battery, tell him at once to plug the Mac in. Under 30%, commit what works, start no new build or subagent, and say so in the reply: an empty battery stops every session until someone plugs the Mac in.

## Shell scripts

- Never edit a shell script while it runs: bash reads it as it goes and fails with `unexpected EOF`. Wait for it to exit.

## Signed commits

- A signed commit fails with `keydb_search failed: Operation timed out`? If the PID in `~/.gnupg/public-keys.d/pubring.db.lock` is dead (`ps -p`), delete that lock file.
