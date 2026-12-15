# Getting started

Your first session, then the integrations that each need a sign-in.
[docs/usage.md](usage.md) is the full reference for every screen.

## Before you start

- Open the app from the README's [Quick start](../README.md#quick-start), or run `bun run desktop` from a clone.
  If omp is missing, the app shows the install command and **Retry**; install [Bun](https://bun.sh) first when needed.
- **Get started** walks you through setup one step per screen: it signs you in to a model provider right there, then opens your first session.
  An existing `/login` sign-in in omp's terminal counts too; you do not need to sign in twice.
  The [Get started reference](usage/get-started.md) describes all five steps, automatic checks, and local dismissal.

## On Windows, through WSL

omp-agents does not run on Windows itself yet: it starts sessions through a Unix shell and talks to them over Unix sockets.
It runs inside WSL, the Linux that Windows ships, the same way it runs on Linux.
Nobody has tested this path end to end yet; please report what breaks.

1. Use Windows 11, whose WSL shows Linux app windows on your desktop.
   In PowerShell, run `wsl --install -d Ubuntu`, restart, and open **Ubuntu** from the Start menu.
2. Inside Ubuntu, install the libraries the app window needs, then Git, the GitHub CLI, and Bun:

   ```sh
   sudo apt update
   sudo apt install -y git gh unzip libnss3 libgtk-3-0 libgbm1 libasound2t64 libxss1 libxshmfence1
   curl -fsSL https://bun.sh/install | bash
   ```

   On Ubuntu older than 24.04, the sound library is `libasound2` instead of `libasound2t64`.
3. Install omp and sign in, as the README's [Quick start](../README.md#quick-start) says, all inside Ubuntu.
4. Clone this repository under your Linux home folder, such as `~/code/omp-agents`, not under `/mnt/c`: sessions and worktrees on the Windows drive run much slower.
5. Run `bun install --frozen-lockfile`, then `bun run desktop`. The dashboard opens as a window on your Windows desktop.

Keep your projects inside Ubuntu too, since omp, Git, and the dashboard all run there.
Use Ctrl where the docs say Cmd.

## Your first session

1. Click **New conversation** at the top of the sidebar, or press Cmd+Shift+O (Ctrl+Shift+O on Linux and Windows), or S outside a text field.
2. Pick the workspace omp runs in, and a branch or a new worktree if the folder is a git repository.
3. Type a prompt and press Enter.
   omp starts when you send the first message, so a draft you leave starts nothing.
4. While the turn runs, Enter queues a follow-up for when it finishes, Cmd+Enter (Ctrl+Enter) steers the running turn, and Cmd+. (Ctrl+.) interrupts it.
5. Cmd-click (Ctrl-click) another session in the sidebar to open it in a split pane, up to four.
6. Click **End session** in the session's header when you are done.
   Ending removes the git worktree the session worked in, and keeps its branch and any worktree with uncommitted changes.

Press `?` to list every shortcut, and Cmd+K (Ctrl+K) to open the command menu.

## See your terminal sessions

Sessions you start in a terminal show only once omp publishes them:

```sh
omp config set collab.autoStart control
```

Then restart those sessions, or run `/new` or `/collab` in each.
You can also pick **Control** or **Read-only** on Get started's terminal sessions step; it changes no other setting.
The [starter kit](../templates/omp/README.md) sets this for you.

## Pull requests

1. Install the [GitHub CLI](https://cli.github.com).
2. Run `gh auth login`.
3. Open the **Pull requests** tab.

## Integrations

Open **Settings › Integrations**.
Each service there reaches omp's sessions through an MCP server, so connecting it once gives both the dashboard and every new omp session its tools.
[Integrations](usage/integrations.md) describes each row's states and menu.

### Slack

Slack needs a dedicated app and an HTTPS redirect, so it takes the most setup.

1. Create a new internal app in [Your Slack apps](https://api.slack.com/apps); leave any existing production app unchanged.
2. In the app, open **Agents** and turn on **Slack Model Context Protocol (MCP) Server**.
3. Add the user scopes for what omp may search, read, and send; the setup form lists the scopes it accepts.
4. Turn on token rotation.
   Slack cannot turn it off later, and omp refuses a sign-in without it.
5. Register an HTTPS redirect URL on the app, and have a TLS terminator you trust forward it to the HTTP callback on this machine, port 3000 unless you change it.
   An HTTP localhost address does not work as the redirect.
6. On the Slack row, click **Set up**, paste the client ID and client secret, and save.
7. Click **Connect**.

## Set up a new computer

Two sources rebuild your setup: this repository's [starter kit](../templates/omp/README.md) and [Settings sync](usage/settings-sync.md).
Neither carries a sign-in, a session, or anything that names this machine, so a few steps stay by hand.

1. Install omp and Bun, clone this repository, and run `bun run omp-template` (add `--maintainer` for the maintainer profile).
   This installs the extensions, the `docs/` references, the kit's skills, agents, and commands, and the profile's scripts.
2. Open the dashboard, enter your remote in **Settings › Sync**, and sync.
   This brings omp's `config.yml`, `AGENTS.md`, `APPEND_SYSTEM.md`, your own skills, agents, commands, and extensions, such as the `land` tool, and the dashboard's preferences, workspaces, and source control settings.
   omp loads extensions only when a session starts, so restart any omp session that was already open.
3. The first sync has no shared base, so a file both the kit and the remote hold, such as `AGENTS.md`, conflicts when they differ; choose the remote side to keep the version you use.
4. Sign in again: model providers with `/login`, each integration under **Settings › Integrations**, `gh auth login`, and your SSH keys.
5. Recreate what stays on one machine: routines, scheduled sends, and pins, and reinstall omp plugins such as pstack.

Settings sync skips a skill folder that is a link, so keep each skill as a real folder under `~/.omp/agent/skills/`, and link to it from other tools instead.
Sessions and their history stay on the old computer.
