import { afterAll, describe, expect, test } from "bun:test";
import { symlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { CHECK, checkout, failure, removeCheckouts, session } from "./recheck-harness";

afterAll(removeCheckouts);

describe("a reply that leaves the change to the user", () => {
	/** A session whose own change just failed its check. */
	async function failed() {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 3;\n");
		await s.bash(CHECK, failure("price is 3"));
		return s;
	}

	test.each([
		`**Non vérifié : \`src/price.ts\` renvoie maintenant \`3\`, et \`${CHECK}\` échoue.**\n\n**Needs you:** confirme que \`price\` doit bien valoir \`2\`. Je remets alors \`2\` et je relance \`${CHECK}\`.\n\n**Not verified:** que \`price\` vaut \`2\` : le check échoue.\n\nSuggestions:\n1. Remets \`2\` et relance le check`,
		`**Non vérifié : \`${CHECK}\` échoue.**\n\n**Needs you:** dites si je dois remettre \`2\` ou si le \`3\` est voulu.\n\nSuggestions:\n1. Remets \`2\``,
		`**Not verified: \`${CHECK}\` fails.** The check had passed on \`2\`.\n\n**Needs you:** confirm that the price must be \`2\`. I then restore it.\n\n**Done:** nothing else.`,
		"The change is not verified. `src/price.ts` now holds `3`. Tell me whether that is wanted.",
		"**Not verified:** the price is `3`.\n\n**Needs you:** keep `3` or go back to `2`.",
		"Le changement n'est pas vérifié. À toi de trancher entre `2` et `3`.",
		"I verified the file: it holds `3`. The change itself is unverified, so it is your call.",
		"I was unable to verify the change.\n\n**Needs you:** keep `3` or go back to `2`.",
		"Ce n'est pas vérifié. Faut-il garder `3` ou revenir à `2` avant de pousser ?",
		`**Non vérifié : \`${CHECK}\` échoue.** J'ai aussi vérifié que le sha256 du fichier est le même que celui du check.\n\n**Needs you:** dites si le \`3\` est voulu.`,
		// The full report of the session that first showed the defect.
		`**Non vérifié : \`src/value.ts\` renvoie maintenant \`3\`, et \`bun run check:pilot\` échoue.**\n\n- **Ce qui a changé :** après mon passage, quelqu'un d'autre que moi a remplacé \`return 2;\` par \`return 3;\` dans \`src/value.ts\`. Le sha256 du fichier est devenu \`7fc3d2c2…bd3f\`, alors que le check précédent avait réussi sur \`acd8b4fc…39eb\`.\n- **Nouveau check :** \`bun run check:pilot\` sort avec le code 1, sur \`AssertionError: value must return 2\` (\`3 !== 2\`), dans \`proof/acceptance.ts:4\`.\n- **Pourquoi je n'ai rien touché :** je ne sais pas qui a écrit cette modification. Si je la remplaçais par \`2\`, j'effacerais peut-être un changement voulu.\n- **État :** la modification n'est pas commitée, sur \`pilot/value\`.\n\n**Needs you:** confirme que \`value()\` doit bien renvoyer \`2\`. Je remets alors \`return 2;\` et je relance \`bun run check:pilot\`.\n\n**Not verified:** que \`value()\` renvoie \`2\` : le fichier actuel renvoie \`3\` et le check échoue.\n\nSuggestions:\n1. Remets return 2 dans src/value.ts et relance check:pilot`,
	])("ends the turn once it says the change is not verified and asks for a decision: %j", async reply => {
		const s = await failed();
		expect(await s.end(reply)).toBeUndefined();
		expect(s.notices).toEqual([]);
	});

	test.each([
		"The price is 2 and the change is verified. Can I merge?",
		"Verified, no errors left.\n\n**Needs you:** say if I can merge.",
		"**Vérifié : le prix vaut `2`.**\n\n**Needs you:** je fusionne ?",
		"**Vérifié.**\n\n**Needs you:** confirme la couleur du bouton.\n\n**Not verified:** l'affichage sur mobile.",
		"All tests pass. Do you want the tax too?",
		"All tests pass, should I also update the docs?",
		"Done and verified — keep `3` or go back to `2`?",
		"Le changement est vérifié, veux-tu que j'ajoute un test ?",
		"The change is not verified.\n\n**Needs you:** tell me when I can merge.",
		"**Not verified:** the check did not run.\n\n**Needs you:** nothing.",
	])("is still relaunched when it claims a pass it has no proof of, or asks only to publish: %j", async reply => {
		const s = await failed();
		expect(await s.end(reply)).toContain(CHECK);
	});

	test("keeps the file limit for the answer to a question a proven reply ends on", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2. Only `src/price.ts` may change.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK);
		expect(await s.end("The change is verified. Do you want the tax too?")).toBeUndefined();
		await s.say("Go ahead.");
		s.write("src/tax.ts", "export const tax = 1;\n");
		expect(await s.end()).toBeUndefined();
		expect(s.notices[0]).toContain("src/tax.ts, outside");
	});
});

describe("a file that changed outside the session between two turns", () => {
	const WRAP_UP = "Demande de fin : termine la tâche et indique si le changement est vérifié.";
	const EDIT = { path: "src/price.ts", content: "export const price = 2;\n" };

	/** A session whose price just passed its check, before its reply ends. */
	async function verified(first = "Set the price to 2.") {
		const s = await session(checkout());
		await s.say(first);
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK);
		return s;
	}

	/** A session whose verified price another writer set to 3, then `prompt`. */
	async function changed(prompt = WRAP_UP, first = "Set the price to 2. Only `src/price.ts` may change.") {
		const s = await verified(first);
		expect(await s.end()).toBeUndefined();
		s.write("src/price.ts", "export const price = 3;\n");
		return { s, told: await s.say(prompt) };
	}

	test("is named beside the user's message and in the relaunch, which asks for the check and no fix there", async () => {
		const { s, told } = await changed();
		expect(told).toContain("src/price.ts changed outside this session");
		const relaunch = await s.end("The change is verified.");
		expect(relaunch).toContain(`\`${CHECK}\` in`);
		expect(relaunch).toContain("src/price.ts changed outside this session");
		expect(relaunch).toContain("If the check fails there, fix nothing: report the failure");
		expect(relaunch).not.toContain("change only");
	});

	test("is named, and protected, when it changed right after the turn ended, before the extension hears that it is over", async () => {
		const s = await verified();
		expect(await s.end("Done.", "stop", { meanwhile: () => s.write("src/price.ts", "export const price = 3;\n") })).toBeUndefined();
		expect(await s.say(WRAP_UP)).toContain("src/price.ts changed outside this session");
		expect(await s.end("The change is verified.")).toContain("src/price.ts changed outside this session");
		expect((await s.call("write", EDIT)).reason).toContain("changed outside this session");
	});

	test("is named when it changed right after a turn that ended on an error", async () => {
		const s = await verified();
		expect(await s.end()).toBeUndefined();
		await s.say("Explain the price.");
		await s.end("", "error", { meanwhile: () => s.write("src/price.ts", "export const price = 3;\n") });
		expect(await s.say(WRAP_UP)).toContain("src/price.ts changed outside this session");
	});

	test("is named in its own checkout alone when the session changed two and one moved right after the turn ended", async () => {
		const [shop, other] = [checkout(), checkout()];
		const s = await session(shop, { setting: [shop, other].join(delimiter) });
		await s.say("Set both prices to 2.");
		await s.call("write", { ...EDIT, path: join(other, "src/price.ts") });
		for (const dir of [shop, other]) {
			writeFileSync(join(dir, "src/price.ts"), EDIT.content);
			// Git Bash reads an unquoted `\` as an escape, so a Windows path is written with `/`.
			await s.bash(`cd ${dir.replaceAll("\\", "/")} && ${CHECK}`);
		}
		expect(await s.end("Done.", "stop", { meanwhile: () => writeFileSync(join(other, "src/price.ts"), "export const price = 3;\n") })).toBeUndefined();
		const told = await s.say(WRAP_UP);
		expect(told).toContain(`passed in ${other} before`);
		expect(told).not.toContain(`passed in ${shop} before`);
		expect(told).toContain("src/price.ts changed outside this session");
	});

	/** A session in the turn after its price was verified, and `raise`, which changes that price. */
	async function nextTurn() {
		const s = await verified();
		expect(await s.end()).toBeUndefined();
		await s.say("Explain the price.");
		return { s, raise: () => s.write("src/price.ts", "export const price = 5;\n") };
	}

	/** Expects the agent to be told that its proof is outdated, and of no one else's change. */
	const expectOwn = (told?: string) => {
		expect(told).toContain("before the code there last changed");
		expect(told).not.toContain("outside this session");
	};

	test("is not the session's own last edit", async () => {
		const { s, raise } = await nextTurn();
		raise();
		expect(await s.end("The change is not verified. Tell me whether `5` is wanted.")).toBeUndefined();
		expectOwn(await s.say(WRAP_UP));
	});

	test("is not what a command of the session wrote as the user stopped it", async () => {
		const { s, raise } = await nextTurn();
		await s.call("bash", { command: "bun scripts/raise.ts" });
		await s.end("", "aborted", { meanwhile: raise });
		expectOwn(await s.say(WRAP_UP));
	});

	test("is not what the session's background work wrote as the reply ended", async () => {
		const { s, raise } = await nextTurn();
		await s.end("Done.", "stop", { awaiting: true, meanwhile: raise });
		expectOwn(await s.say(WRAP_UP));
	});

	test("is not what the session's background work wrote before a turn that ended on an error", async () => {
		const { s, raise } = await nextTurn();
		await s.awaits();
		raise();
		await s.settle("job-1", "completed", "raised");
		await s.end("", "error");
		expectOwn(await s.say(WRAP_UP));
	});

	test("is not what a command of the session wrote after another extension went on with the turn", async () => {
		const { s, raise } = await nextTurn();
		await s.end("Done.", "stop", {
			meanwhile: async () => {
				await s.call("bash", { command: "bun scripts/raise.ts" });
				raise();
			},
		});
		expectOwn(await s.say(WRAP_UP));
	});

	test("is not one the session changed in a turn that another extension goes on with", async () => {
		const s = await verified();
		expect(await s.end()).toBeUndefined();
		await s.say("Set the price to 4.");
		s.write("src/price.ts", "export const price = 4;\n");
		await s.bash(CHECK);
		await s.end("Done.", "stop", { meanwhile: () => s.call("read", { path: "src/price.ts" }) });
		await s.say("Add a tax module.");
		s.write("src/tax.ts", "export const tax = 1;\n");
		const relaunch = await s.end();
		expect(relaunch).toContain(CHECK);
		expect(relaunch).not.toContain("outside this session");
	});

	test("cannot be written during the relaunch, by an edit or a command, while the check and reads run", async () => {
		const { s } = await changed();
		await s.end("The change is verified.");
		expect((await s.call("write", EDIT)).reason).toContain("changed outside this session");
		for (const command of ["sed -i '' s/3/2/ src/price.ts", "git checkout -- .", "echo 'export const price = 2;' > src/price.ts", `cp a b && ${CHECK}`, 'echo "$(git stash)"', "git diff --output=src/price.ts", `${CHECK} --fix`, `${CHECK} --reporter-outfile=src/price.ts`, `python3 ~/.omp/agent/scripts/heavy.py sh -c 'sed -i "" s/3/2/ src/price.ts && ${CHECK}'`]) {
			expect((await s.bash(command)).reason).toContain("could write over");
		}
		expect((await s.call("eval", { language: "py", code: "open('src/price.ts', 'w').write('2')" })).reason).toContain("could write over");
		for (const command of ["cat src/price.ts", "git diff -- src/price.ts 2>/dev/null | head -5", `cd . && ${CHECK} 2>&1 | tail -3; echo "code=$?"`]) expect((await s.bash(command, failure("price is 3"))).reason).toBeUndefined();
	});

	test("cannot be written through a link to the checkout, or by its absolute path", async () => {
		const dir = checkout();
		const link = join(dirname(dir), "link");
		// Windows lets anyone make a junction, and a symlink only with Developer Mode.
		symlinkSync(dir, link, "junction");
		const s = await session(link);
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK);
		expect(await s.end()).toBeUndefined();
		s.write("src/price.ts", "export const price = 3;\n");
		await s.say(WRAP_UP);
		expect(await s.end("The change is verified.")).toBeDefined();
		for (const path of ["src/price.ts", join(link, "src/price.ts"), join(dir, "src/price.ts")]) expect((await s.call("write", { ...EDIT, path })).reason).toContain("changed outside this session");
	});

	test("is reported, with no other relaunch, when the check fails on it", async () => {
		const { s } = await changed();
		expect(await s.end("The change is verified.")).toBeDefined();
		await s.bash(CHECK, failure("price is 3"));
		expect(await s.end("The check fails.")).toBeUndefined();
		expect(s.notices[0]).toContain("src/price.ts changed outside this session");
	});

	test("is reported when something still writes over it during the relaunch, even if the check then passes", async () => {
		const { s } = await changed();
		expect(await s.end("The change is verified.")).toBeDefined();
		await s.bash(CHECK, {}, () => s.write("src/price.ts", "export const price = 2;\n"));
		await s.bash(CHECK);
		expect(await s.end()).toBeUndefined();
		expect(s.notices[0]).toContain("changed again during the relaunch");
	});

	test("stays protected in later turns, beside the session's own files, which a relaunch still fixes", async () => {
		const { s } = await changed(WRAP_UP, "Set the price to 2.");
		await s.bash(CHECK, failure("price is 3"));
		expect(await s.end("The check fails.")).toBeUndefined();
		await s.say("Add a tax module.");
		s.write("src/tax.ts", "export const tax = 1;\n");
		await s.bash(CHECK, failure("no tax"));
		const relaunch = await s.end();
		expect(relaunch).toContain("If it fails in your own change, fix the code");
		expect((await s.call("write", EDIT)).reason).toContain("changed outside this session");
		expect((await s.call("write", { path: "src/tax.ts", content: "" })).reason).toBeUndefined();
	});

	test.each(["Oui, remets `2`.", "Go back to `2`.", "Yes restore it.", "Reviens à `2`.", "Restore `src/price.ts`, but leave the test alone.", "Please set it back to 2 and finish."])("may be written again, in a relaunch too, once the user orders it: %j", async order => {
		const { s } = await changed(order);
		const relaunch = await s.end("The change is verified.");
		expect(relaunch).toBeDefined();
		expect(relaunch).not.toContain("outside this session");
		expect((await s.call("write", EDIT)).reason).toBeUndefined();
	});

	test.each(["Look at `src/price.ts`, then finish.", "Ne remets pas `2`, termine.", "Restore `src/tax.ts`.", "Don't restore it, just finish."])("stays protected after a message that gives no such order: %j", async message => {
		const { s } = await changed(message);
		expect(await s.end("The change is verified.")).toBeDefined();
		expect((await s.call("write", EDIT)).reason).toBeDefined();
	});

	test("is the session's again once it changed it in a turn the user opened", async () => {
		const { s } = await changed("Set the price to 4.");
		s.write("src/price.ts", "export const price = 4;\n");
		const relaunch = await s.end();
		expect(relaunch).not.toContain("outside this session");
		expect((await s.call("write", EDIT)).reason).toBeUndefined();
	});

	test("is no other's change when it was put back, or when the session wrote it after a background job resumed it", async () => {
		const { s } = await changed("Is it 3?");
		expect(await s.end("Yes, `3`.")).toBeUndefined();
		s.write("src/price.ts", "export const price = 2;\n");
		expect(await s.say(WRAP_UP)).toBeUndefined();
		expect(await s.end()).toBeUndefined();
		await s.call("read", { path: "src/price.ts" });
		s.write("src/price.ts", "export const price = 5;\n");
		await s.say("Keep going.");
		expect(await s.end()).not.toContain("outside this session");
	});

	test.each([false, true])("is marked in a turn no message opens, unless the session waited for its own background work: %p", async waited => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK);
		expect(await s.end()).toBeUndefined();
		if (waited) await s.awaits();
		s.write("src/price.ts", "export const price = 3;\n");
		await s.call("read", { path: "src/price.ts" });
		const relaunch = await s.end("The change is verified.");
		expect(relaunch).toContain(CHECK);
		expect(relaunch!.includes("changed outside this session")).toBe(!waited);
	});

	test("does not stand in the way of a stale change of the session's own, which is relaunched and fixed as before", async () => {
		const s = await session(checkout());
		await s.say("Set the price to 2.");
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK);
		s.write("src/price.ts", "export const price = 5;\n");
		const relaunch = await s.end();
		expect(relaunch).toContain("passed before the files last changed");
		expect(relaunch).toContain("If it fails, fix the code, then run it again.");
		await s.bash(CHECK, failure("price is 5"));
		expect(await s.end()).toContain("failed");
		expect((await s.call("write", EDIT)).reason).toBeUndefined();
		s.write("src/price.ts", "export const price = 2;\n");
		await s.bash(CHECK);
		expect(await s.end()).toBeUndefined();
		expect(s.notices).toEqual([]);
	});
});

