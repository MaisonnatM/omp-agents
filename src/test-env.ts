import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "omp-agents-agent-"));
process.env.PI_CODING_AGENT_DIR = dir;
process.env.CLAUDE_CONFIG_DIR = join(dir, "claude");
process.env.CODEX_HOME = join(dir, "codex");
process.env.XDG_CONFIG_HOME = join(dir, "config");
// Run from an omp session, tests inherit its PI_SESSION_ID, and the session-trailer git hook would stamp it on every test commit.
// They inherit that hook too, in GIT_CONFIG_PARAMETERS, which starts a shell for every commit even without the ID.
delete process.env.PI_SESSION_ID;
delete process.env.GIT_CONFIG_PARAMETERS;
// Those parameters also carried the identity tests commit under; a machine with no global git identity has no other.
process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = "test";
process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = "test@example.com";
// removeTree and heavy.py run their commands at macOS background priority, which waits for minutes while the CPUs are
// busy, as under a land check; tests check what those commands do, so they run them at normal priority.
process.env.OMP_HEAVY_QOS = "default";
// Git starts `git maintenance run --auto` after each commit, merge, and fetch, and for each push it receives, one more
// process at about 200 ms each on Windows; a test's throwaway repositories never need it.
process.env.GIT_CONFIG_COUNT = "1";
process.env.GIT_CONFIG_KEY_0 = "maintenance.auto";
process.env.GIT_CONFIG_VALUE_0 = "false";
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
