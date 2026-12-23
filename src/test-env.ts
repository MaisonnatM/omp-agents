import { setDefaultTimeout } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEST_LIMIT_MS } from "./test-limit";

// Under `--parallel`, as landing, the pre-push hook, and CI run, this wins over `--timeout`; without it, Bun reads only the flag.
setDefaultTimeout(TEST_LIMIT_MS);

const dir = mkdtempSync(join(tmpdir(), "omp-agents-agent-"));
process.env.PI_CODING_AGENT_DIR = dir;
process.env.CLAUDE_CONFIG_DIR = join(dir, "claude");
process.env.CODEX_HOME = join(dir, "codex");
process.env.XDG_CONFIG_HOME = join(dir, "config");
// Run from an omp session, tests inherit its PI_SESSION_ID, and the session-trailer git hook would stamp it on every test commit.
// They inherit that hook too, in GIT_CONFIG_PARAMETERS, which starts a shell for every commit even without the ID.
delete process.env.PI_SESSION_ID;
delete process.env.GIT_CONFIG_PARAMETERS;
// removeTree and heavy.py run their commands at macOS background priority, which waits for minutes while the CPUs are
// busy, as under a land check; tests check what those commands do, so they run them at normal priority.
process.env.OMP_HEAVY_QOS = "default";
// Git starts `git maintenance run --auto` after each commit, merge, and fetch, and for each push it receives, one more
// process at about 200 ms each on Windows; a test's throwaway repositories never need it.
// Those parameters also carried the identity tests commit under, which a machine with no global git identity lacks.
process.env.GIT_CONFIG_COUNT = "3";
process.env.GIT_CONFIG_KEY_0 = "maintenance.auto";
process.env.GIT_CONFIG_VALUE_0 = "false";
process.env.GIT_CONFIG_KEY_1 = "user.name";
process.env.GIT_CONFIG_VALUE_1 = "test";
process.env.GIT_CONFIG_KEY_2 = "user.email";
process.env.GIT_CONFIG_VALUE_2 = "test@example.com";
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
