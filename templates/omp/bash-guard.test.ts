import { afterAll, describe, expect, test } from "bun:test";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkBash, checkEval, checkRead } from "./agent/extensions/bash-guard/rules";
import { expandLiterals, located } from "./agent/extensions/shell/commands";

const dirs: string[] = [];
afterAll(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const blocked = (line: string, cwd: string | null = "/tmp") => checkBash(line, cwd) !== undefined;
/** `path` as a bash line names it: Git Bash reads an unquoted `\` as an escape. */
const slashed = (path: string) => path.replaceAll("\\", "/");

test.skipIf(process.platform === "win32")("lets a script edit follow `cd <scratch>;` only into a folder it can enter", () => {
	const dir = mkdtempSync("/tmp/guard-enter-");
	dirs.push(dir);
	writeFileSync(join(dir, "file"), "");
	const edit = (folder: string) => blocked(`cd ${folder}; sed -i '' 's/a/b/' package.json`, resolve(import.meta.dir, "../.."));
	expect(edit(dir)).toBe(false);
	expect(edit(`${dir}/file`)).toBe(true);
	chmodSync(dir, 0o444);
	expect(edit(dir)).toBe(true);
	chmodSync(dir, 0o755);
});

describe("secret files", () => {
	test("blocks printing a .env file or the dashboard token", () => {
		for (const line of [
			"cat .env",
			"cat apps/web/.env.local",
			"head -n 5 .env.production",
			"tail .env*",
			"less ~/.config/omp-agents/token",
			'cat "${XDG_CONFIG_HOME:-$HOME/.config}/omp-agents/token"',
			"cd app && cat .env",
			"bash -c 'cat .env'",
			"echo $(cat ~/.config/omp-agents/token)",
			"cat ~/.config/omp-agents/token | pbcopy && curl -H 'Authorization: Bearer x' http://127.0.0.1:4317/api/x",
		]) {
			expect(blocked(line), line).toBe(true);
		}
		expect(checkBash("cat .env", "/tmp")?.reason).toContain("cut -d= -f1 .env");
		expect(checkBash("cat ~/.config/omp-agents/token", "/tmp")?.reason).toContain("dashboard-api.sh");
	});

	test("lets templates, names only, loading, and the documented curl header through", () => {
		for (const line of [
			"cat .env.example",
			"cat .env.local.sample",
			"cut -d= -f1 .env",
			"set -a; . .env; set +a; bun dev --port 23456",
			"export $(grep -v '^#' .env | xargs)",
			'curl -sS -H "Authorization: Bearer $(cat "${XDG_CONFIG_HOME:-$HOME/.config}/omp-agents/token")" http://127.0.0.1:4317/api/dashboard/update',
			"sh ~/.omp/agent/scripts/dashboard-api.sh /api/dashboard/update -X PUT -d '{}'",
			"cat README.md .envrc-notes.md | head",
			"rg TOKEN src/env.ts",
		]) {
			expect(blocked(line), line).toBe(false);
		}
	});

	test("the read tool", () => {
		expect(checkRead("/repo/.env")).toBeDefined();
		expect(checkRead(".env.local:1-20")).toBeDefined();
		expect(checkRead("~/.config/omp-agents/token")).toBeDefined();
		expect(checkRead(".env.example")).toBeUndefined();
		expect(checkRead("src/env.ts")).toBeUndefined();
		expect(checkRead("local://env.md")).toBeUndefined();
	});
});

describe("skipped hooks", () => {
	test("blocks --no-verify, commit -n, and a moved hooks path", () => {
		for (const line of [
			"git commit --no-verify -m wip",
			"git commit -nm wip",
			"git commit -anm wip",
			"git -C /repo push --no-verify origin feature",
			"git -c core.hooksPath=/dev/null commit -m wip",
			"git -c core.hooksPath=/dev/null -c user.name=x commit -m wip",
			"cd /repo && git commit -n -m x",
		]) {
			expect(blocked(line), line).toBe(true);
		}
		expect(checkBash("git -c core.hooksPath=/dev/null commit -m shots", "/tmp")?.reason).toContain("gh pr edit <number> -R <owner>/<repo> --attach <file>#<alt text>");
	});

	test("lets ordinary commits and pushes through, a message that mentions the flag included", () => {
		for (const line of [
			"git commit -m wip",
			"git commit -m -n",
			'git commit -m "drop --no-verify from the docs"',
			"git commit --message -n",
			"git push -n origin feature",
			"git commit -am fix",
			"git -c user.name=x commit -m y",
			"rg -- --no-verify docs",
		]) {
			expect(blocked(line), line).toBe(false);
		}
	});
});

describe("default ports", () => {
	test("blocks a server on a default port", () => {
		for (const line of [
			"bun run dev -- --port 3000",
			"vite --port=5173",
			"PORT=4317 bun src/server.ts",
			"env PORT=8080 node server.js",
			"export PORT=3001",
			"next dev -p 3000",
			"npm run dev -- -p 4200",
			"python3 -m http.server",
			"python3 -m http.server 8000",
			"nohup bun dev --port 5000 &",
		]) {
			expect(blocked(line), line).toBe(true);
		}
		expect(checkBash("vite --port 5173", "/tmp")?.reason).toContain("between 20000 and 39999");
	});

	test("lets free ports, clients, and other -p flags through", () => {
		for (const line of [
			"bun run dev -- --port 23817",
			"PORT=29123 bun src/server.ts",
			"vite --port 0",
			"python3 -m http.server 28000",
			"curl --port 3000 localhost",
			"ssh -p 8080 host",
			"mkdir -p 3000",
			"docker run -p 8080:80 nginx",
			"lsof -i :3000",
			"echo PORT=3000 >> notes.txt",
			"curl http://localhost:3000/health",
		]) {
			expect(blocked(line), line).toBe(false);
		}
	});
});

describe("the omp-agents dashboard", () => {
	test("blocks killing or quitting it by port, name, or pattern", () => {
		for (const line of [
			"kill $(lsof -ti :4317)",
			"lsof -ti:4317 | xargs kill -9",
			"pkill -f omp-agents",
			"pkill -f src/server.ts",
			"pkill bun",
			"killall bun",
			"killall Electron",
			"kill $(pgrep -f keeper.ts)",
			`osascript -e 'quit app "omp agents"'`,
			`osascript -e 'tell application "omp agents" to quit'`,
		]) {
			expect(blocked(line), line).toBe(true);
		}
		expect(checkBash("pkill -f omp-agents", "/tmp")?.reason).toContain("update itself");
	});

	test("lets other kills through", () => {
		for (const line of [
			"kill %1",
			"kill $(lsof -ti :23456)",
			"pkill -f vite",
			"pkill -f /Users/u/code/omp-agents-wt/topic/node_modules/.bin/vite",
			"killall node",
			"kill -0 12345",
			"cd ~/code/omp-agents && kill %1",
			`osascript -e 'quit app "Safari"'`,
		]) {
			expect(blocked(line), line).toBe(false);
		}
	});

	test("a numeric pid of a dashboard process, by its command line", async () => {
		// Windows has no `/bin/bash`; Git's bash is on its Path.
		const bash = process.platform === "win32" ? "bash" : "/bin/bash";
		const fake = spawn(bash, ["-c", "sleep 30; :", "/x/omp-agents/src/server.ts"], { stdio: "ignore" });
		const other = spawn(bash, ["-c", "sleep 30; :", "/x/something-else.ts"], { stdio: "ignore" });
		try {
			await Promise.all([once(fake, "spawn"), once(other, "spawn")]);
			expect(blocked(`kill ${fake.pid}`)).toBe(true);
			expect(blocked(`kill -9 ${other.pid}`)).toBe(false);
		} finally {
			fake.kill();
			other.kill();
		}
	});
});

describe("rewriting main", () => {
	const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
	const repo = (land: boolean) => {
		const dir = mkdtempSync(join(tmpdir(), "bash-guard-"));
		dirs.push(dir);
		execFileSync("git", ["init", "-q", "-b", "main", dir]);
		if (land) {
			mkdirSync(join(dir, ".omp"));
			writeFileSync(join(dir, ".omp/land.json"), JSON.stringify({ checks: ["true"] }));
		}
		git(dir, "add", "-A");
		git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
		const feature = `${dir}-feature`;
		dirs.push(feature);
		git(dir, "worktree", "add", "-q", "-b", "feature", feature);
		return { main: dir, feature };
	};
	const plain = repo(false);
	const landed = repo(true);

	const backup = "git fetch origin main && git push origin origin/main:refs/backup/main-20261216T1200";

	test("refuses a force push that reaches main or master without a backup and a lease, giving the recipe", () => {
		for (const [line, cwd] of [
			["git push --force", plain.main],
			["git push -f origin main", plain.feature],
			["git push origin +feature:main", plain.feature],
			["git push --force-with-lease origin HEAD", plain.main],
			[`git -C ${plain.feature} push -uf origin feature:refs/heads/main`, "/"],
			["git push --mirror --force", plain.feature],
			// A backup does not excuse a force without a lease.
			[`${backup} && git push --force origin main`, plain.feature],
			[`${backup} && git push -f origin main`, plain.feature],
			[`${backup} && git push --force-with-lease origin +main`, plain.feature],
			// The backup must hold the tip of the branch and remote the force-push rewrites, pushed before it.
			["git push origin origin/master:refs/backup/master-1 && git push --force-with-lease origin main", plain.feature],
			["git push upstream upstream/main:refs/backup/main-1 && git push --force-with-lease origin main", plain.feature],
			["git push origin origin/main:refs/heads/main-old && git push --force-with-lease origin main", plain.feature],
			["git push --force-with-lease origin main && git push origin origin/main:refs/backup/main-1", plain.feature],
			["git push --force-with-lease origin origin/main:refs/backup/main-1 main", plain.feature],
			[`${backup} && git push --mirror --force-with-lease`, plain.feature],
		] as const) {
			const verdict = checkBash(line, cwd);
			expect(verdict?.ask, line).toBeUndefined();
			expect(verdict?.reason, line).toContain("&& git push --force-with-lease origin");
			expect(verdict?.reason, line).toContain("/main:refs/backup/main-");
		}
	});

	test("lets a lease force-push of main through after a backup of the same remote tip earlier in the line", () => {
		for (const [line, cwd] of [
			[`${backup} && git push --force-with-lease origin main`, plain.feature],
			[`${backup} && git push --force-with-lease origin HEAD`, plain.main],
			["git push origin refs/remotes/origin/main:refs/backup/main-1; git push --force-with-lease=main:abc123 origin feature:main", plain.feature],
		] as const) {
			expect(checkBash(line, cwd), line).toBeUndefined();
		}
	});

	test("asks before deleting main or master, backed up or not", () => {
		for (const [line, cwd] of [
			["git push origin --delete master", plain.feature],
			["git push origin :main", plain.feature],
			[`${backup} && git push --force-with-lease origin --delete main`, plain.feature],
		] as const) {
			expect(checkBash(line, cwd)?.ask, line).toBeDefined();
		}
	});

	test("lets plain pushes to main, force pushes to a branch, and land repositories through", () => {
		for (const [line, cwd] of [
			["git push origin main", plain.main],
			["git push", plain.main],
			["git push --force", plain.feature],
			["git push -f origin feature", plain.feature],
			["git push --force-with-lease origin HEAD", plain.feature],
			// `land/gate.ts` refuses every push to the target here, force or not.
			["git push -f origin main", landed.feature],
			["git push -f origin main", null],
		] as const) {
			expect(checkBash(line, cwd), line).toBeUndefined();
		}
	});

	test("refuses every way to move the local default branch by its ref, saying what to do instead", () => {
		git(plain.main, "remote", "add", "here", ".");
		for (const line of [
			"git update-ref refs/heads/main feature",
			'git merge-base --is-ancestor main feature && git update-ref -m "fast-forward main" refs/heads/main "$(git rev-parse feature)" b5751f7',
			"git update-ref -d refs/heads/main",
			"printf 'update refs/heads/main %s\\n' $(git rev-parse feature) | git update-ref --stdin",
			"git update-ref --stdin <<EOF\nupdate refs/heads/main feature\nEOF",
			"git symbolic-ref refs/heads/main refs/heads/feature",
			"git branch -f main feature",
			"git branch --force main",
			"git branch -qf main feature",
			"git branch -M feature main",
			"git branch -M main",
			"git branch -m main old",
			"git branch -C feature main",
			"git branch -D main",
			"git fetch . feature:main",
			"git fetch -q . pilot/value:refs/heads/main",
			"git fetch . +HEAD:main",
			"git fetch origin feature:main",
			"git fetch --force origin main:main",
			"git fetch --depth 1 origin +main:main",
			"git fetch . 'refs/heads/*:refs/heads/*'",
			"git pull . feature:main",
			"git push . feature:main",
			"git push . --delete main",
			`git push ${slashed(plain.main)} HEAD:main`,
			`git push ${pathToFileURL(plain.main).href} HEAD:main`,
			"git push here feature:main",
			"git checkout -B main feature",
			"git switch -C main feature",
			"git switch --force-create=main feature",
			"git worktree add -B main ../x feature",
			"B=main; git branch -f $B feature",
			"bash -c 'git branch -f main feature'",
		]) {
			const verdict = checkBash(line, plain.feature);
			expect(verdict?.ask, line).toBeUndefined();
			expect(verdict?.reason, line).toContain("run `git merge <branch>` in the checkout that is on main");
		}
		expect(checkBash("git update-ref HEAD feature", plain.main)?.reason).toContain("moves the local main");
		expect(checkBash("git update-ref refs/heads/main feature", landed.feature)?.reason).toContain("call `land`");
		expect(checkBash('cd "$D" && git branch -f main feature', plain.feature)?.reason).toContain("Write the directory out");
	});

	test("lets other refs, other branches, a catch-up with the remote, and a new repository's first branch through", () => {
		for (const [line, cwd] of [
			["git update-ref refs/backup/main-1 main", plain.main],
			["git update-ref -d refs/tmp/pr8252", plain.main],
			["git update-ref refs/omp/memory HEAD", landed.main],
			["git update-ref refs/heads/main-2 main", plain.main],
			["git update-ref HEAD main", plain.feature],
			["printf 'create refs/backup/x main\\nverify refs/heads/main main\\n' | git update-ref --stdin", plain.main],
			["git symbolic-ref HEAD refs/heads/main", plain.feature],
			["git branch -f feature main", plain.main],
			["git branch -D feature", plain.main],
			["git branch -m renamed", plain.feature],
			["git branch -M main", plain.main],
			["git branch fix main", plain.main],
			["git branch -dr origin/main", plain.main],
			["git fetch origin main", plain.main],
			["git fetch origin main:main", plain.feature],
			["git fetch origin refs/heads/main:refs/heads/main", landed.feature],
			["git fetch --depth 1 origin main:main", plain.feature],
			["git fetch origin main:refs/backup/main-1", plain.feature],
			["git fetch . main:feature", plain.main],
			["git push origin feature:main", plain.feature],
			["git checkout -B feature main", plain.feature],
			["git checkout main", plain.main],
			["git switch -c fix main", plain.main],
			["git merge feature", plain.main],
			["rg 'git update-ref refs/heads/main x' docs", plain.main],
			['cd "$D" && git init -q && git branch -M main', plain.main],
			["git update-ref refs/heads/main x", tmpdir()],
		] as const) {
			expect(checkBash(line, cwd), line).toBeUndefined();
		}
		const fresh = mkdtempSync(join(tmpdir(), "bash-guard-"));
		dirs.push(fresh);
		execFileSync("git", ["init", "-q", "-b", "trunk", fresh]);
		expect(checkBash("git branch -M main", fresh)).toBeUndefined();
		git(fresh, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
		git(fresh, "branch", "-m", "master");
		expect(checkBash("git branch -M main", fresh)).toBeUndefined();
		// `origin/HEAD` names the default branch, so a `main` beside it is any other branch.
		const other = repo(false);
		git(other.main, "branch", "develop");
		git(other.main, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop");
		expect(checkBash("git branch -f main feature", other.feature)).toBeUndefined();
		expect(checkBash("git branch -f develop feature", other.feature)?.reason).toContain("moves the local develop");
	});
});

describe("omp data", () => {
	// Written with forward slashes, as in Git Bash, where an unquoted backslash escapes the next character.
	const home = (process.env.HOME ?? homedir()).replaceAll("\\", "/");

	test("refuses rm of omp sessions, memory, or dashboard data, naming the trash command", () => {
		for (const [line, cwd, target] of [
			["rm -rf ~/.omp/agent/sessions/x", "/", "~/.omp/agent/sessions/x"],
			["rm $HOME/.omp/agent/memory.db", "/", "$HOME/.omp/agent/memory.db"],
			[`rm -r ${home}/.config/omp-agents`, "/", `${home}/.config/omp-agents`],
			["cd ~/.omp/agent && rm -rf sessions", "/", "sessions"],
			["rm -rf .omp", home, ".omp"],
			["sudo rm -rf ~/.omp/wt/../agent", "/", "~/.omp/wt/../agent"],
			["rm -f /tmp/a ~/.config/omp-agents/token", "/", "~/.config/omp-agents/token"],
		] as const) {
			const verdict = checkBash(line, cwd);
			expect(verdict?.reason, line).toContain(`\`trash ${target}\``);
			expect(verdict?.ask, line).toBeUndefined();
		}
	});

	test("lets rm of worktrees and other files through", () => {
		for (const [line, cwd] of [
			["rm -rf ~/.omp/wt/abc", "/"],
			["rm -rf ~/.ompx ~/.config/omp-agents-old", "/"],
			["rm -rf .omp/land.json", "/tmp"],
			["rm -rf $DIR/.omp", "/"],
			["trash ~/.omp/agent/sessions/x", "/"],
		] as const) {
			expect(checkBash(line, cwd), line).toBeUndefined();
		}
	});
});

describe("script edits", () => {
	test("blocks an in-place sed or perl edit and a one-file Python rewrite", () => {
		for (const line of [
			"sed -i '' 's/a/b/' src/x.ts",
			"sed -i.bak -e 's/a/b/' src/x.ts",
			"cd app && perl -pi -e 's/a/b/' src/x.ts",
			`python3 -c "from pathlib import Path; p=Path('x.ts'); p.write_text(p.read_text().replace('a','b'))"`,
		]) {
			expect(checkBash(line, "/repo")?.reason, line).toContain("`edit` tool");
		}
		expect(checkBash("sed -i '' 's/a/b/' /tmp/x.ts src/y.ts", "/repo")?.reason).toContain("`edit` tool");
	});

	const python = (body: string, before = "cd /tmp/copy && ") => `${before}python3 - <<'E'\n${body}\nE`;
	const rewrite = "p='src/a.ts';t=open(p).read()\nopen(p,'w').write(t.replace('a','b'))";

	test("lets a script rewrite one file of a copy in a scratch directory, named from there or in full", () => {
		for (const line of [
			"cd /tmp/copy && sed -i '' 's/a/b/' src/a.ts",
			"cd /repo && cd /tmp/copy && perl -pi -e 's/a;b/c/' ../other/a.ts && bun a.ts",
			python(rewrite),
			python(rewrite.replace("src/a.ts", "/tmp/copy/a.ts"), ""),
			python("from pathlib import Path\np = Path('a.ts')\np.write_text(p.read_text().replace('f(x)', \"g('x')\"))  # it's one"),
			python("s = open('a.md').read()\nwith open('a.md', 'w', encoding='utf-8') as f:\n    f.write(re.sub('x', 'y', s))"),
		]) {
			expect(checkBash(line, "/repo"), line).toBeUndefined();
		}
		expect(checkBash("sed -i '' 's/a/b/' src/a.ts", "/tmp/copy")).toBeUndefined();
	});

	test("lets a script rewrite a session's own local:// file, and blocks an address that climbs out of it", () => {
		for (const line of ["sed -i.bak -e 's/a/b/' local://notes.md", "f=local://notes.md\nsed -i.bak -e 's/a/b/' $f", "sed -i '' 's/a/b/' local://drafts/notes.md"]) {
			expect(checkBash(line, "/repo"), line).toBeUndefined();
		}
		for (const file of ["local://../../AGENTS.md", "local://drafts/../../AGENTS.md", "local:///repo/a.ts", "local://%2e%2e/a.ts", "local://$F", "local://a.md src/a.ts"]) {
			expect(checkBash(`sed -i.bak -e 's/a/b/' ${file}`, "/repo")?.reason, file).toContain("`edit` tool");
		}
	});

	test("blocks a script that reaches a file outside the scratch directory through a symlink in it", () => {
		const scratch = slashed(mkdtempSync(join(tmpdir(), "bash-guard-link-")));
		const outside = mkdtempSync(join(homedir(), ".bash-guard-outside-"));
		dirs.push(scratch, outside);
		// Windows lets anyone make a junction, and a symlink only with Developer Mode.
		symlinkSync(outside, join(scratch, "copy"), "junction");
		for (const line of [`cd ${scratch}/copy && sed -i '' 's/a/b/' src/a.ts`, `sed -i '' 's/a/b/' ${scratch}/copy/a.ts`, python(rewrite, `cd ${scratch}/copy && `)]) expect(checkBash(line, "/repo")?.reason).toContain("`edit` tool");
		expect(checkBash(`cd ${scratch} && sed -i '' 's/a/b/' src/a.ts`, "/repo")).toBeUndefined();
	});

	test("blocks a script whose file leaves the scratch directory, or whose directory or path it cannot read", () => {
		for (const line of [
			"sed -i '' 's/a/b/' /tmp/../repo/a.ts",
			"cd /tmp/../repo && sed -i '' 's/a/b/' a.ts",
			"cd /tmp/copy && sed -i '' 's/a/b/' ../../repo/a.ts",
			"cd $COPY && sed -i '' 's/a/b/' a.ts",
			"sed -i '' 's/a/b/' /tmp/$COPY/a.ts",
			"cd /repo || cd /tmp/copy && sed -i '' 's/a/b/' a.ts",
			"(cd /tmp/copy && ls) && sed -i '' 's/a/b/' a.ts",
			python(rewrite, "cd /repo && "),
			python(rewrite, "cd /tmp/copy; "),
			python(rewrite, "cd /tmp/copy\n"),
			python(rewrite, "cd $COPY && "),
			python(rewrite, "(cd /tmp/copy && ls) && "),
			python(rewrite.replace("src/a.ts", "../../repo/a.ts")),
			python(rewrite.replace("src/a.ts", "/repo/a.ts")),
			python(rewrite.replace("p='src/a.ts'", "p=sys.argv[1]")),
			python(rewrite.replace("p='src/a.ts'", "p='src/a.ts';p='/repo/a.ts'")),
			python(rewrite.replace("p='src/a.ts'", "p=f'{root}/a.ts'")),
			python(rewrite.replace("p='src/a.ts'", "p='/re' 'po/a.ts'")),
			python(`${rewrite}\nopen('/repo/b.ts','w').write(t)`),
			python(`${rewrite}\nopen(root+'/b.ts','w').write(t)`),
			python(`${rewrite}\nopen('/repo/b.ts',mode='w').write(t)`),
			python(`${rewrite}\nPath('/repo/b.ts').open('w').write(t)`),
			python(`${rewrite}\nPath('b.ts').replace('/repo/b.ts')`),
			python(`${rewrite}\nshutil.copy(p, '/repo/b.ts')`),
			python(`os.chdir('/repo')\n${rewrite}`),
			`${python(rewrite)}\ncd /repo && ${python(rewrite, "")}`,
			python(rewrite).replace("'E'", "E").replace("src/a.ts", "$ROOT/a.ts"),
		]) {
			expect(checkBash(line, "/repo")?.reason, line).toContain("`edit` tool");
		}
	});

	test("lets a script edit scratch files through a variable set once, or past a cd whose failure harms nothing", () => {
		const edit = "sed -i '' 's/a/b/' bash-guard.test.ts";
		for (const line of [`d=/tmp/copy; cd $d; ${edit}`, `d=/tmp/copy\ncd "\${d}" && ${edit}`, "d=/tmp/copy; sed -i '' 's/a/b/' $d/a.ts"]) expect(checkBash(line, "/repo"), line).toBeUndefined();
		// This file is in `import.meta.dir`, where a failed `cd` leaves the edit.
		expect(checkBash(`cd /tmp/copy; ${edit}`, "/repo")).toBeUndefined();
		expect(checkBash(`cd /tmp/copy; ${edit}`, import.meta.dir)).toBeDefined();
		for (const line of [`cd /tmp/copy; ${edit} | tee /repo/out`, `cd /tmp/copy; ${edit}; echo x > /repo/out`, `d=/tmp/copy; cd $d; ${edit}; echo x > /repo/out`]) expect(checkBash(line, "/repo"), line).toBeDefined();
		for (const line of [
			`cp b.ts bash-guard.test.ts; cd /tmp/copy; ${edit}`,
			`d=/tmp/copy; d=/repo; cd $d && ${edit}`,
			`d=/tmp/copy; read d; cd $d && ${edit}`,
			`d=/tmp/copy; cd $d || true; ${edit}`,
			"d=/tmp/copy; for d in src; do sed -i '' 's/a/b/' $d/a.ts; done",
			`(d=/tmp/copy); cd $d && ${edit}`,
		]) expect(checkBash(line, "/repo"), line).toBeDefined();
	});

	test("lets a scratch script a line saves and runs rewrite scratch files only", () => {
		const saved = (file: string, run = "/tmp/fix.py", at = "/tmp/fix.py", tag = "'E'") => `cat > ${at} <<${tag}\np='${file}'; s=open(p).read()\nopen(p,'w').write(s.replace('a','b'))\nE\npython3 ${run}`;
		expect(checkBash(saved("/tmp/a.gd"), "/repo")).toBeUndefined();
		for (const line of [saved("/repo/a.gd"), saved("a.gd"), saved("/tmp/a.gd", "/tmp/other.py"), saved("/tmp/a.gd", "fix.py", "fix.py"), saved("/tmp/a.gd", "/tmp/fix.py", "/tmp/fix.py", "E"), `${saved("/tmp/a.gd")}\npython3 fix.py`, saved("/tmp/a.gd").replace("\nE\n", "\nimport os; os.replace('/tmp/a.gd', '/repo/a.gd')\nE\n")]) {
			expect(checkBash(line, "/repo"), line).toBeDefined();
		}
	});

	test("names the file and quotes the lines the script selects", () => {
		// Outside the temporary directory, whose files a script may rewrite.
		const repo = mkdtempSync(join(homedir(), ".guard-sed-"));
		try {
			mkdirSync(join(repo, "src"));
			writeFileSync(join(repo, "src/x.ts"), ["const a = 1;", "const old = foo(a);", "return old;", "OLD();"].join("\n"));
			const reason = (line: string) => checkBash(line, repo)?.reason ?? "";
			const sed = reason("sed -i '' 's/\\(old\\) =/new =/' src/x.ts");
			expect(sed).toContain(`\`${join(repo, "src/x.ts")}\``);
			expect(sed).toContain("read <file>:N-M");
			expect(sed).toContain("[FILE#TAG]");
			expect(sed).toContain("2: const old = foo(a);");
			expect(sed).not.toContain("3: return old;");
			expect(reason("cd src && perl -pi -e 's/old/new/gi' x.ts")).toContain("2: const old = foo(a);\n3: return old;\n4: OLD();");
			expect(reason("sed -i '' '3,4d' src/x.ts")).toContain("3: return old;\n4: OLD();");
			expect(reason("sed -i '' 's/absent/x/' src/x.ts")).not.toContain("selects");
		} finally {
			rmSync(repo, { recursive: true, force: true });
		}
	});

	test("lets plain sed, bulk transforms, and new files through", () => {
		for (const line of [
			"sed -n 1,40p build.log",
			"sed 's/a/b/' src/x.ts > /tmp/y",
			"sed -i '' 's/a/b/' src/*.ts",
			"sed -i '' 's/\"nuxt\": \"3\"/\"nuxt\": \"4\"/' dev/package.json packages/tests/package.json",
			"perl -pi -e 's/a/b/' src/x.ts src/y.ts",
			"find src -name '*.ts' | xargs sed -i '' 's/a/b/'",
			"rg -l old src | xargs perl -pi -e 's/old/new/'",
			`python3 -c "open('/tmp/out.txt','w').write('hi')"`,
			"sed -i '' 's#https://a#https://b#' /tmp/check.sh",
			"sed -i '' 's/a/b/' /dev/null",
			"perl -pi -e 's/a/b/' /private/tmp/x.txt",
			`for f in src/a.ts "src/b.ts"; do sed -i '' 's/a/b/' "$f"; done`,
			"for f in src/a.ts src/b.ts\ndo\n  perl -pi -e 's/a/b/' \"${f}\"\ndone",
			`for f in $(rg -l old src); do sed -i '' 's/old/new/' "$f"; done`,
		]) {
			expect(blocked(line), line).toBe(false);
		}
	});

	test("blocks a loop that edits one literal file", () => {
		expect(checkBash(`for f in src/a.ts; do sed -i '' 's/a/b/' "$f"; done`, "/repo")?.reason).toContain(`\`${resolve("/repo", "src/a.ts")}\``);
		expect(checkBash(`for f in /tmp/a.ts src/b.ts; do sed -i '' 's/a/b/' "$f"; done`, "/repo")?.reason).toContain("`edit` tool");
	});

	test("lets a script edit a file under ~/code that no repository holds, unless the line climbs with ..", () => {
		const file = slashed(join(homedir(), "code/no-such-folder-of-scripts/x.mjs"));
		expect(checkBash(`sed -i '' 's/a/b/' ${file}`, "/repo")).toBeUndefined();
		expect(checkBash(`sed -i '' 's/a/b/' ${file.replace("/x.mjs", "/pkg/../x.mjs")}`, "/repo")).toBeDefined();
		expect(checkBash(`cd ${file.replace("/x.mjs", "/pkg")} && cd .. && sed -i '' 's/a/b/' x.mjs`, "/repo")).toBeDefined();
		expect(checkBash(`sed -i '' 's/a/b/' ${slashed(join(homedir(), "code/x.mjs"))}`, "/repo")).toBeDefined();
		expect(checkBash(`perl -pi -e 's/a/$1b/g; s|c|d|' ${file}`, "/repo")).toBeUndefined();
		for (const end of ["> run.py", ">run.py", "2> run.py", "| tee run.py"]) expect(checkBash(`sed -i '' 's/a/b/' ${file} ${end}`, "/repo"), end).toBeDefined();
		for (const script of ["-e 's/a/b/w run.py'", "'s/a/b/;w run.py'", "-e 's/a/b/' -e 'w run.py'", "-f edit.sed"]) expect(checkBash(`sed -i '' ${script} ${file}`, "/repo"), script).toBeDefined();
	});

	test("the eval tool", () => {
		expect(checkEval("p = Path('src/x.ts')\np.write_text(p.read_text().replace('old', 'new'))")).toBeDefined();
		expect(checkEval("s = open('a.md').read()\nwith open('a.md', 'w') as f:\n    f.write(re.sub('x', 'y', s))")).toBeDefined();
		expect(checkEval("await Bun.write('a.ts', (await Bun.file('a.ts').text()).replace('x', 'y'))")).toBeDefined();
		expect(checkEval("for p in Path('src').rglob('*.ts'):\n    p.write_text(p.read_text().replace('old', 'new'))")).toBeUndefined();
		expect(checkEval("Path('/tmp/report.md').write_text('\\n'.join(rows))")).toBeUndefined();
		expect(checkEval("print(read('src/x.ts').replace('a', 'b'))")).toBeUndefined();
		const scratch = "s = open('/tmp/a.sh').read().replace('a', 'b')\nopen('/tmp/a.sh', 'w').write(s)";
		expect(checkEval(scratch)).toBeUndefined();
		for (const cell of [scratch.replaceAll("/tmp/a.sh", "a.sh"), scratch.replaceAll("/tmp/", "/tmp/../repo/"), `${scratch}\nwrite('/repo/a.sh', s)`, `${scratch}\nawait tool.write(x)`, `!cp /tmp/a.sh /repo/a.sh\n${scratch}`, `${scratch}\nopen(root, 'w').write(s)`, `import os\n${scratch}\nos.replace('/tmp/a.sh', '/repo/a.sh')`]) {
			expect(checkEval(cell), cell).toBeDefined();
		}
	});
});

describe("literal loops and variables", () => {
	const gitCommands = (line: string) => located(expandLiterals(line), null).filter(c => c.words[0] === "git").map(c => c.words.join(" "));

	test("write out a loop over literal words and a variable a literal assignment sets, and leave the rest", () => {
		expect(gitCommands("for b in x y; do git -C /wt/$b pull; done")).toEqual(["git -C /wt/x pull", "git -C /wt/y pull"]);
		expect(gitCommands('W=/wt/a; git -C "${W}" pull && git -C $WX pull')).toEqual(["git -C /wt/a pull", "git -C $WX pull"]);
		expect(gitCommands("for b in $(ls); do git -C /wt/$b pull; done")).toEqual(["git -C /wt/$b pull"]);
		expect(gitCommands("W=/wt/a; W=$(pwd); git -C $W pull")).toEqual(["git -C $W pull"]);
	});

	test("write out an outer loop around inner loops, each up to its own done", () => {
		expect(gitCommands("for v in 1 2; do for p in $P; do git -C /wt/$v add $p; done; for p in $P; do git -C /wt/$v rm $p; done; done; git -C /wt/$v pull")).toEqual([
			"git -C /wt/1 add $p", "git -C /wt/1 rm $p", "git -C /wt/2 add $p", "git -C /wt/2 rm $p", "git -C /wt/$v pull",
		]);
		expect(gitCommands("for v in a b; do for v in $P; do git -C /wt/$v pull; done; done")).toEqual(["git -C /wt/$v pull"]);
	});

	test("write out a loop over a full glob as the folders it matches, and leave a relative one", () => {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "loop-glob-")));
		try {
			for (const name of ["try-1", "try-2", "other"]) mkdirSync(join(root, name));
			const removed = (word: string) => gitCommands(`for p in ${word}; do git rm "$p"; done`).sort();
			expect(removed(`${root}/try-*`)).toEqual([`git rm ${root}/try-1`, `git rm ${root}/try-2`]);
			expect(removed(`${root}/none-*`)).toEqual([`git rm ${root}/none-*`]);
			for (const word of ["try-*", "$ROOT/try-*", `${root}/try-* $MORE`]) expect(removed(word), word).toEqual(["git rm $p"]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
