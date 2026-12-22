import { afterAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { delimiter, dirname, join } from "node:path";
import { CHECK, checkout, failure, git, ONE_CHECK, removeCheckouts, session } from "./recheck-harness";

afterAll(removeCheckouts);

describe("a reply that ends with a valid proof", () => {
	test("gets no relaunch after a pass on the final files", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK);
		expect(await s.end()).toBeUndefined();
		expect(s.notices).toEqual([]);
	});

	test.each([
		["its own exit code printed", `${CHECK}; echo "code=$?"`, { text: "ok\ncode=0" }],
		["a queue wrapper in front", `python3 ~/.omp/agent/scripts/heavy.py ${CHECK}`, {}],
		["a queue wrapper around a shell's script", `python3 ~/.omp/agent/scripts/heavy.py sh -c '${CHECK}'`, {}],
		["a queue wrapper around a script that moves and sets a variable", `timeout 300 python3 ~/.omp/agent/scripts/heavy.py bash -lc "cd . && CI=1 ${CHECK} 2>&1"`, {}],
		["a queue wrapper that takes the script alone", `python3 ~/.omp/agent/scripts/heavy.py '${CHECK} 2>&1' 2>&1`, {}],
		["a shell's script", `sh -c '${CHECK}'`, {}],
		["its own exit code printed in a script whose output is cut", `python3 ~/.omp/agent/scripts/heavy.py sh -c '${CHECK}; echo "code=$?"' | tail -5`, { text: "ok\ncode=0" }],
		["its exit code traced behind another command", `${CHECK}; ls missing`, { exit: 2, trace: { script: `${CHECK}; ls missing`, units: [{ at: 0, nodes: [{ k: "simple", lo: 0, hi: CHECK.length, state: "ok", runs: 1, st: 0 }] }] } }],
	])("counts a pass with %s", async (_, command, ran) => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(command, ran);
		expect(await s.end()).toBeUndefined();
	});

	test.each([
		`python3 ~/.omp/agent/scripts/heavy.py sh -c '${CHECK} | tail -5'`,
		`python3 ~/.omp/agent/scripts/heavy.py sh -c '${CHECK}; true'`,
		`python3 ~/.omp/agent/scripts/heavy.py '${CHECK} | tail -5'`,
		`python3 ~/.omp/agent/scripts/heavy.py sh -c '${CHECK}' | tail -5`,
		`python3 ~/.omp/agent/scripts/heavy.py sh -c '${CHECK}' &`,
		`python3 ~/.omp/agent/scripts/heavy.py sh -c 'echo ${CHECK}'`,
		`sh -c '${CHECK} || true'`,
		`sh -c 'true || ${CHECK}'`,
		`python3 ~/.omp/agent/scripts/heavy.py sh -c 'exit 0; ${CHECK}'`,
	])("does not count a script that hides the check's exit code: %s", async command => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(command);
		expect(await s.end()).toContain(CHECK);
	});

	test("reads a failure in a shell's script behind the queue wrapper", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 3;\n");
		await s.bash(`python3 ~/.omp/agent/scripts/heavy.py sh -c '${CHECK}'`, failure("price is 3"));
		expect(await s.end()).toContain(`${CHECK}\` in`);
		expect(await s.end()).toBeUndefined();
	});

	test("gets no relaunch once the check that failed passes on the fix", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 3;\n");
		await s.bash(CHECK, failure("price is 3"));
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK);
		expect(await s.end()).toBeUndefined();
	});

	test("gets no relaunch when the files are back to exactly what passed", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK);
		s.write("src/price.ts", "export const price = 4;\n");
		s.write("src/price.ts", "export const price = 2;\n");
		expect(await s.end()).toBeUndefined();
	});

	test("counts a pass that ended in the background", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(`${CHECK}; echo "exit: $?"`, { job: "slow" });
		await s.settle("slow", "completed", "ok\nexit: 0\n");
		expect(await s.end()).toBeUndefined();
	});

	test.each([
		["with the sum of the changed file", "export const price = 2;\n", "", false],
		["not with the sum of other content", "export const price = 1;\n", "", true],
		["not for another copy", "export const price = 2;\n", " in the copy at /elsewhere/shop", true],
	])("takes a pass the user reports during the turn %s", async (_, content, where, relaunches) => {
		const s = await session(checkout());
		const sum = createHash("sha256").update(content).digest("hex");
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.say(`CI: \`${CHECK}\` passed on src/price.ts (sha256 ${sum})${where}.`);
		expect((await s.end()) !== undefined).toBe(relaunches);
	});
});

describe("a reply that ends without a valid proof", () => {
	test("is relaunched with the exact check when none ran", async () => {
		const dir = checkout();
		const s = await session(dir);
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		expect(await s.end("All verified.")).toContain(`\`${CHECK}\` in ${dir} did not run`);
		await s.bash(CHECK);
		expect(await s.end()).toBeUndefined();
	});

	test("is relaunched when the files changed after the pass, even between two turns", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK);
		s.write("src/price.ts", "export const price = 5;\n");
		expect(await s.end()).toContain("passed before the files last changed");
		s.write("src/price.ts", "export const price = 2;\n");
		expect(await s.end()).toBeUndefined();
		s.write("src/price.ts", "export const price = 3;\n");
		await s.say("Wrap up and tell me whether it is verified.");
		expect(await s.end("It is verified.")).toContain("passed before the files last changed");
	});

	test("is relaunched when a check passed while the files changed under it", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK, {}, () => s.write("src/price.ts", "export const price = 3;\n"));
		expect(await s.end()).toContain(CHECK);
	});

	test("is relaunched for the check the user named, which no other replaces", async () => {
		const s = await session(checkout({ test: "bun test", typecheck: "tsc" }));
		await s.say("Passe le prix à 2, puis lance `bun run typecheck`.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash("bun test src/price.test.ts");
		const relaunch = await s.end();
		expect(relaunch).toContain("`bun run typecheck`");
		expect(relaunch).not.toContain("`bun test");
	});

	test("is relaunched for each check the repository names for the changed files", async () => {
		const s = await session(checkout({ test: "bun test", lint: "biome check" }, { ".omp/targeted-checks.json": JSON.stringify({ "src/**": ["bun run test", "bun run lint"] }) }));
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash("bun run test");
		const relaunch = await s.end();
		expect(relaunch).toContain("`bun run lint`");
		expect(relaunch).not.toContain("`bun run test`");
	});

	test.each([
		["runs on one file only", `${CHECK} src/other.test.ts`, {}],
		["runs on some cases only", `${CHECK} --filter=price`, {}],
		["is still running in the background", `${CHECK} & echo "code=$?"`, { text: "code=0" }],
		["is still running in a background group", `(${CHECK}) & echo "code=$?"`, { text: "code=0" }],
		["ends in a pipe that hides its exit code", `${CHECK} | tail -2`, {}],
	])("is relaunched when the check %s", async (_, command, ran) => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(command, ran);
		expect(await s.end()).toContain("ran, but not whole");
	});

	test("is relaunched for the check that failed when another one passed after it", async () => {
		const s = await session(checkout({}));
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 3;\n");
		await s.bash("cargo test", failure("price is 3"));
		await s.bash("cargo clippy");
		expect(await s.end()).toContain("`cargo test`");
		await s.bash("cargo clippy");
		expect(await s.end()).toBeUndefined();
		expect(s.notices[0]).toContain("`cargo test` failed");
	});

	test("is relaunched for the declared script, not for another tool run on a folder of its name", async () => {
		const s = await session(checkout({ test: "bun test" }));
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash("bunx eslint test");
		expect(await s.end()).toContain("`bun run test`");
	});

	test.each(["src/price.ts", "README.md"])("asks a later request for its own check, not for the one an earlier request that changed %s named", async path => {
		const s = await session(checkout({ test: "bun test", typecheck: "tsc" }));
		await s.say("Only `src/price.ts` may change. Set the price to 2, then run `bun run typecheck`.");
		s.write(path, "// changed\n");
		await s.bash("bun run typecheck");
		expect(await s.end()).toBeUndefined();
		await s.say("Add a tax module.");
		s.write("src/tax.ts", "export const tax = 1;\n");
		expect(await s.end()).toContain("`bun run test`");
	});

	test("is relaunched after a failure as after a missing run, and the fix that then passes ends it", async () => {
		const s = await session(checkout({ test: "bun test" }));
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 3;\n");
		await s.bash("bun test src/price.test.ts");
		expect(await s.end()).toContain("ran, but not whole");
		await s.bash("bun test", failure("price is 3"));
		expect(await s.end()).toContain("`bun test` in");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash("bun test");
		expect(await s.end()).toBeUndefined();
		expect(s.notices).toEqual([]);
	});

	test.each(["web/page.tsx", "web/page.css"])("is relaunched for the check alone when it changed %s, and never for a screenshot", async path => {
		const s = await session(checkout(ONE_CHECK, { ".omp/ui-paths": "web/**/*.tsx\nweb/**/*.css\n", [path]: "// page\n" }));
		await s.say("Make the page wider.");
		s.write(path, "// wider page\n");
		const relaunch = await s.end();
		expect(relaunch).toContain(CHECK);
		expect(relaunch).not.toContain("screen");
		await s.bash(CHECK);
		expect(await s.end()).toBeUndefined();
		expect(s.notices).toEqual([]);
	});

	test("does not take a pass in a temporary copy for one here", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(`copy=$(mktemp -d); cp -R . "$copy" && cd "$copy" && ${CHECK}`);
		expect(await s.end()).toContain(CHECK);
	});
});

describe("beside the user's next message", () => {
	const WRAP_UP = "Wrap up and tell me whether it is verified.";

	/** A session whose change passed its check and was settled. */
	async function verified(dir = checkout(), checks = [CHECK]) {
		const s = await session(dir);
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		for (const check of checks) await s.bash(check);
		expect(await s.end()).toBeUndefined();
		return s;
	}

	test("the agent hears that the code changed since the check passed, until it has a result again", async () => {
		const dir = checkout();
		const s = await verified(dir);
		s.write("src/price.ts", "export const price = 3;\n");
		const told = await s.say(WRAP_UP);
		expect(told).toContain(`\`${CHECK}\` passed in ${dir} before the code there last changed`);
		expect(told).toContain(`Before you call the change verified, run \`${CHECK}\``);
		await s.bash(CHECK, failure("price is 3"));
		expect(await s.say(WRAP_UP)).toBeUndefined();
	});

	test("the agent hears it of a pass the user reported", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		const content = "export const price = 2;\n";
		s.write("src/price.ts", content);
		await s.say(`CI: \`${CHECK}\` passed on src/price.ts (sha256 ${createHash("sha256").update(content).digest("hex")}).`);
		expect(await s.end()).toBeUndefined();
		s.write("src/price.ts", "export const price = 3;\n");
		expect(await s.say(WRAP_UP)).toContain(`run \`${CHECK}\``);
	});

	test("the agent hears of each check the repository names for the change", async () => {
		const checks = ["bun run test", "bun run lint"];
		const s = await verified(checkout({ test: "bun test", lint: "biome check" }, { ".omp/targeted-checks.json": JSON.stringify({ "src/**": checks }) }), checks);
		s.write("src/price.ts", "export const price = 3;\n");
		expect(await s.say(WRAP_UP)).toContain("run `bun run test`, `bun run lint`");
	});

	test.each([undefined, "bun test src/price.test.ts"])("the agent hears it of code it changed after the pass with the checks left out, though %s passed on it", async other => {
		const s = await verified();
		await s.say("Set it to 3, but don't run the tests.");
		s.write("src/price.ts", "export const price = 3;\n");
		if (other) await s.bash(other);
		expect(await s.end()).toBeUndefined();
		expect(await s.say(WRAP_UP)).toContain(`run \`${CHECK}\``);
	});

	test.each(["Review my PR.", "What does the price module do?", "Is the change verified?", "Rename it, but don't run the tests."])("%j hears what changed and no call to run the check", async prompt => {
		const s = await verified();
		s.write("src/price.ts", "export const price = 3;\n");
		const told = await s.say(prompt);
		expect(told).toContain("does not cover the files as they are now");
		expect(told).not.toContain("run `");
	});

	test.each([
		["the files are as they passed", "src/price.ts", "export const price = 2;\n"],
		["the documentation alone changed", "README.md", "# The shop\n"],
	])("the agent hears nothing when %s", async (_, path, content) => {
		const s = await verified();
		if (path === "src/price.ts") s.write(path, "export const price = 3;\n");
		s.write(path, content);
		expect(await s.say(WRAP_UP)).toBeUndefined();
	});

	test("the agent hears nothing of a change that is not the session's, or that /ship proves", async () => {
		const other = await session(checkout());
		await other.say("Run the check.");
		await other.bash(CHECK);
		await other.end();
		other.write("src/price.ts", "export const price = 3;\n");
		expect(await other.say(WRAP_UP)).toBeUndefined();
		const s = await verified();
		s.entries.push({ type: "custom", customType: "omp-ship.state", data: { stage: "implement" } });
		s.write("src/price.ts", "export const price = 3;\n");
		expect(await s.say(WRAP_UP)).toBeUndefined();
	});

	test.each([
		["names the check", () => `CI says \`${CHECK}\` failed: price must be 2.`],
		["quotes the relaunch", (relaunch: string) => `You were told:\n${relaunch}\n\nCI says \`${CHECK}\` failed: price must be 2.`],
	])("a failure the user reports after a relaunch is heard when it %s", async (_, report) => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 3;\n");
		await s.bash(CHECK, failure("price is 3"));
		const relaunch = await s.end();
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK);
		expect(await s.end()).toBeUndefined();
		expect(await s.say(report(relaunch!))).toContain("disputed");
	});

	test("a relaunch alone is no report, even once its check passed on these files, nor is an earlier one the user quotes", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 3;\n");
		await s.bash(CHECK, failure("price is 3"));
		const first = (await s.end())!;
		s.write("src/price.ts", "export const price = 4;\n");
		await s.bash(CHECK, failure("price is 4"));
		const last = (await s.end())!;
		await s.bash(CHECK);
		expect(await s.beside(last)).toBeUndefined();
		expect(await s.end()).toBeUndefined();
		expect(await s.beside(`You told it:\n${first.replace(/^/gm, "> ")}`)).toBeUndefined();
	});

	test("a relaunch that another extension's text joins gets no second instruction", async () => {
		const s = await verified();
		await s.say("Now set it to 3.");
		s.write("src/price.ts", "export const price = 3;\n");
		const relaunch = await s.end();
		expect(relaunch).toContain("passed before the files last changed");
		expect(await s.beside(`${relaunch}\n\nDid you update the changelog?`)).toBeUndefined();
	});
});

describe("the limit", () => {
	test("stops at the second identical failure, whatever its duration", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 3;\n");
		expect(await s.end()).toBeDefined();
		await s.bash(CHECK, { exit: 1, text: "AssertionError: price is wrong\n[took 1.21s]" });
		expect(await s.end()).toContain("failed");
		s.write("src/price.ts", "export const price = 4;\n");
		const { note } = await s.bash(CHECK, { exit: 1, text: "AssertionError: price is wrong\n[took 3.90s]" });
		expect(note).toContain("failed twice the same way");
		expect((await s.bash(CHECK)).reason).toContain("may not run again");
		expect(await s.end()).toBeUndefined();
		expect(s.notices).toHaveLength(1);
	});

	test("stops at the third run when each failure differs", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 3;\n");
		expect(await s.end()).toContain("Runs left: 3");
		for (const [what, left] of [["a", 2], ["bb", 1]] as const) {
			await s.bash(CHECK, failure(what));
			expect(await s.end()).toContain(`Runs left: ${left}`);
		}
		await s.bash(CHECK, failure("ccc"));
		expect((await s.bash(`cd . && ${CHECK} | tail -3`)).reason).toContain("ran 3 times");
		expect((await s.call("eval", { language: "py", code: 'subprocess.run(["bun", "run", "check:price"])' })).reason).toContain("ran 3 times");
		expect(await s.end()).toBeUndefined();
		expect(await s.end("Verified.")).toBeUndefined();
	});

	test("counts the runs before the first relaunch", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 3;\n");
		await s.bash(CHECK, failure("a"));
		expect(await s.end()).toContain("Runs left: 2");
		await s.bash(CHECK, failure("bb"));
		await s.bash(CHECK, failure("ccc"));
		expect((await s.bash(CHECK)).reason).toContain("ran 3 times");
		expect(await s.end()).toBeUndefined();
	});

	test("stops when a relaunch changes nothing", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		expect(await s.end()).toBeDefined();
		expect(await s.end()).toBeUndefined();
		expect(s.notices[0]).toContain("as before the last relaunch");
	});

	test("does not hold a session back before its first relaunch", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		for (let i = 0; i < 5; i++) {
			s.write("src/price.ts", `export const price = ${i + 3};\n`);
			expect((await s.bash(CHECK, failure("same"))).reason).toBeUndefined();
		}
		expect((await s.call("bash", { command: "git commit -am wip" })).reason).toBeUndefined();
	});
});

describe("no relaunch follows", () => {
	test.each([[127, "sh: bun: command not found"], [1, 'error: Script not found "check:price"']])("a check that could not start (exit %i), and another command does not replace it", async (exit, text) => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		expect((await s.bash(CHECK, { exit, text })).note).toContain("No other command replaces it");
		await s.bash("npx vitest run");
		expect(await s.end()).toBeUndefined();
		expect(s.notices[0]).toContain("could not start");
	});

	test("a wait for capacity, which costs no run and leaves the check due", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		expect((await s.bash(CHECK, { exit: 75, text: "no worker free" })).note).toContain("counts as no run");
		expect(await s.end("The check waits for a worker.")).toBeUndefined();
		expect(s.notices).toEqual([]);
		await s.say("A worker is free, you can run the check.");
		expect(await s.end()).toContain("Runs left: 3");
	});

	test("a failure the user reports on files that passed here, and the third report ends the runs", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK);
		await s.end();
		expect(await s.say(`CI says \`${CHECK}\` failed: price must be 2.`)).toContain("disputed");
		expect((await s.call("bash", { command: "git -c user.name=Bot commit -am 'price'" })).reason).toContain("did not ask for a commit");
		expect(await s.end()).toBeUndefined();
		await s.say(`CI says \`${CHECK}\` failed: price must be a number.`);
		expect((await s.bash(CHECK)).reason).toBeUndefined();
		expect((await s.bash(CHECK)).reason).toContain("ran 3 times");
	});

	test("a change already outside the files the user allowed", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2. Only `src/price.ts` may change.");
		s.write("src/price.ts", "export const price = 2;\n");
		s.write("src/tax.ts", "export const tax = 1;\n");
		expect(await s.end()).toBeUndefined();
		expect(s.notices[0]).toContain("src/tax.ts");
	});

	test("a file the user forbids, whose name does not allow it", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2. Only `src/price.ts` may change.");
		await s.say("Do not touch `src/tax.ts`.");
		s.write("src/tax.ts", "export const tax = 1;\n");
		expect(await s.end()).toBeUndefined();
		expect(s.notices[0]).toContain("src/tax.ts, outside");
	});

	test.each([
		["planned only", false, "Here is the plan."],
		["asked a question", true, "The price is 2. Do you want the tax too?"],
	])("a change outside the allowed files after a reply that %s", async (_, changes, reply) => {
		const s = await session(checkout());
		await s.say("Set the price to 2. Only `src/price.ts` may change.");
		if (changes) {
			s.write("src/price.ts", "export const price = 2;\n");
			await s.bash(CHECK);
		}
		expect(await s.end(reply)).toBeUndefined();
		await s.say("Go ahead.");
		s.write("src/tax.ts", "export const tax = 1;\n");
		expect(await s.end()).toBeUndefined();
		expect(s.notices[0]).toContain("src/tax.ts, outside");
	});

	test("a change no check is known for, which is reported as unverified", async () => {
		const s = await session(checkout({}));
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		expect(await s.end()).toBeUndefined();
		expect(s.notices[0]).toContain("no check is known");
	});

	test.each([
		["a turn that changed nothing", "Explain the price module.", undefined],
		["a review, whatever it left behind", "Review my PR.", "src/probe.ts"],
		["a change to the documentation alone", "Reword the readme.", "README.md"],
		["a request to leave the checks out", "Set the price to 2, but don't run the tests.", "src/price.ts"],
	])("%s", async (_, prompt, path) => {
		const s = await session(checkout());
		await s.say(prompt);
		if (path) s.write(path, "// left here\n");
		expect(await s.end()).toBeUndefined();
	});

	test("a reply that asks the user something", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		expect(await s.end("The price may be rounded.\n\n**Which rounding do you want?**\n\nSuggestions:\n1. Round up")).toBeUndefined();
	});

	test.each(["the user writes", "the agent asks the user"])("%s during a relaunch", async what => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		expect(await s.end()).toBeDefined();
		if (what === "the user writes") await s.say("Wait, leave it.");
		else await s.call("ask", { html: "<form></form>" });
		s.write("src/price.ts", "export const price = 3;\n");
		expect(await s.end()).toBeUndefined();
	});

	test("the user stops the turn", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		expect(await s.end("", "aborted")).toBeUndefined();
		expect(await s.end()).toBeUndefined();
	});

	test("a /ship run or a landing, which asks for its own proof", async () => {
		const s = await session(checkout());
		s.entries.push({ type: "custom", customType: "omp-ship.state", data: { stage: "implement" } });
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		expect(await s.end()).toBeUndefined();
		s.entries.push({ type: "custom", customType: "omp-ship.state", data: { stopped: true } });
		await s.say("Set it to 3 and land.");
		s.write("src/price.ts", "export const price = 3;\n");
		await s.call("land", { divergence: "None" });
		expect(await s.end()).toBeUndefined();
		await s.say("Set it to 4.");
		s.write("src/price.ts", "export const price = 4;\n");
		expect(await s.end()).toBeDefined();
	});
});

describe("during a relaunch", () => {
	async function relaunched(prompt = "Set the price to 2.") {
		const dir = checkout();
		const s = await session(dir);
		await s.say(prompt);
		s.write("src/price.ts", "export const price = 3;\n");
		expect(await s.end()).toBeDefined();
		return { dir, s };
	}

	test.each([
		["bash", { command: "git add . && git commit -m 'Set the price'" }],
		["bash", { command: "git -c user.name=Bot -C . commit -am x" }],
		["bash", { command: "git push origin HEAD" }],
		["bash", { command: "gh pr create --draft" }],
		["bash", { command: "gh issue comment 4 --body status" }],
		["bash", { command: `python3 -c 'import subprocess; subprocess.run(["git", "push"])'` }],
		["bash", { command: "curl -X POST https://api.example.com/deploys" }],
		["eval", { language: "py", code: 'd = await commit.draft()\nawait d.commit("Set the price", [])' }],
		["eval", { language: "js", code: "await Bun.$`git push`" }],
		["land", { divergence: "None" }],
	])("%s %j is refused when the user did not ask for it", async (tool, input) => {
		const { s } = await relaunched();
		expect((await s.call(tool, input)).reason).toContain("did not ask for");
	});

	test("a commit the user ordered passes, and one their text only mentions does not", async () => {
		const commit = { command: "git commit -am 'Set the price'" };
		expect((await (await relaunched("Set the price to 2, then commit.")).s.call("bash", commit)).reason).toBeUndefined();
		expect((await (await relaunched("Passe le prix à 2 et committe.")).s.call("bash", commit)).reason).toBeUndefined();
		expect((await (await relaunched("Set the price to 2, as these commit messages say.")).s.call("bash", commit)).reason).toBeDefined();
		expect((await (await relaunched("Set the price to 2. Do not commit.")).s.call("bash", commit)).reason).toBeDefined();
	});

	test("the approved test, the manifest, and the script the check runs stay as they are", async () => {
		const { dir, s } = await relaunched();
		for (const path of ["src/price.test.ts", "package.json", join(dir, "../judge/price.ts")]) expect((await s.call("write", { path, content: "" })).reason).toContain("judges this change");
		expect((await s.call("write", { path: "src/price.ts", content: "" })).reason).toBeUndefined();
		expect((await s.call("read", { path: "src/price.test.ts" })).reason).toBeUndefined();
	});

	test("a script or a task that acts beyond the files is refused, and one that does not runs", async () => {
		const { s } = await relaunched();
		s.write("push.sh", "cd .\ngit push origin HEAD\n");
		s.write("notify.py", 'import requests\nrequests.post("https://example.com")\n');
		s.write("build.sh", "mkdir -p dist\n");
		for (const command of ["bash push.sh", "cd src && ../push.sh", "python3 notify.py", "make publish", "echo 'git push' > p.sh; sh p.sh"]) expect((await s.call("bash", { command })).reason).toContain("did not ask for");
		expect((await s.call("eval", { language: "py", code: 'subprocess.run(["bash", "push.sh"])' })).reason).toContain("did not ask for");
		expect((await s.call("bash", { command: "bash build.sh" })).reason).toBeUndefined();
	});

	test("a subagent is refused, even one that only reads, since nothing watches its commands", async () => {
		const { s } = await relaunched();
		expect((await s.call("task", { tasks: [{ task: "Fix the price and commit." }] })).reason).toContain("subagent");
		expect((await s.call("eval", { language: "js", code: 'await agent("Fix the price and commit.")' })).reason).toContain("subagent");
		expect((await s.call("task", { tasks: [{ agent: "thermonuclear-reviewer", task: "Review the price." }] })).reason).toContain("subagent");
		expect((await s.call("write", { path: "agent://Helper", content: "Commit the price." })).reason).toContain("subagent");
	});

	test("a pass counts for nothing once a command rewrote the test", async () => {
		const { s } = await relaunched();
		s.write("src/price.test.ts", "// loosened\n");
		await s.bash(CHECK);
		expect(await s.end()).toBeUndefined();
		expect(s.notices[0]).toContain(join("src", "price.test.ts"));
	});

	test("a file outside the ones the user allowed is refused", async () => {
		const { s } = await relaunched("Passe le prix à 2. Seul `src/price.ts` est modifiable.");
		expect((await s.call("write", { path: "src/tax.ts", content: "" })).reason).toContain("outside it");
	});
});

describe("the trace in the session file", () => {
	test("says once that the extension is on, and each time it gives up, also without a UI", async () => {
		const dir = checkout({});
		const s = await session(dir, { hasUI: false });
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		expect(await s.end()).toBeUndefined();
		await s.say("Set it to 3.");
		s.write("src/price.ts", "export const price = 3;\n");
		expect(await s.end()).toBeUndefined();
		const gaveUp = { kind: "gave-up", reason: expect.stringContaining("no check is known") };
		expect(s.states()).toEqual([{ kind: "on", scope: [dir] }, gaveUp, gaveUp]);
		expect(s.notices).toEqual([]);
	});

	test("is left by no subagent", async () => {
		const s = await session(checkout(), { kind: "sub" });
		await s.say("Set the price to 2.");
		expect(s.states()).toEqual([]);
	});
});

test.each([`'${CHECK} && git push'`, `'git push; ${CHECK}'`, `sh -c '${CHECK} && git push'`].map(line => `python3 ~/.omp/agent/scripts/heavy.py ${line}`))("a relaunch allows no push beside the check in the queue's script: %s", async command => {
	const s = await session(checkout());
	await s.say("Set the price to 2.");
	s.write("src/price.ts", "export const price = 2;\n");
	expect(await s.end()).toBeDefined();
	expect((await s.call("bash", { command })).reason).toContain("the user did not ask for a push");
});

test("a relaunch lets the check go through the queue wrapper", async () => {
	const s = await session(checkout());
	await s.say("Set the price to 2.");
	s.write("src/price.ts", "export const price = 2;\n");
	expect(await s.end()).toContain("behind a queue such as `heavy.py`");
	expect((await s.bash(`python3 ~/.omp/agent/scripts/heavy.py ${CHECK}`)).reason).toBeUndefined();
	expect(await s.end()).toBeUndefined();
	expect(s.notices).toEqual([]);
});

describe("the setting", () => {
	test("leaves the extension without a listener when it is unset", async () => {
		expect((await session(checkout(), { setting: "" })).listens).toBe(false);
	});

	test("covers the checkouts it lists and their worktrees, and no other", async () => {
		const dir = checkout();
		const worktree = join(dirname(dir), "topic");
		git(dir, "worktree", "add", "-q", worktree);
		for (const [cwd, relaunches] of [[dir, true], [worktree, true], [checkout(), false]] as const) {
			const s = await session(cwd, { setting: ["/nowhere", dir].join(delimiter) });
			await s.say("Set the price to 2.");
			s.write("src/price.ts", "export const price = 2;\n");
			expect((await s.end()) !== undefined).toBe(relaunches);
		}
	});

	test("leaves subagents alone", async () => {
		const s = await session(checkout(), { kind: "sub" });
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		expect(await s.end()).toBeUndefined();
	});
});
