import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { packageDir } from "../../src/omp/install";

// A prompt that tells an agent to pass `bash` a parameter omp dropped still reads well, so only a check against the installed
// omp's own schema finds it: omp dropped `async`, and prompts kept asking for it.
const root = join(import.meta.dir, "../..");
const source = readFileSync(join(packageDir, "src/tools/bash.ts"), "utf8");

/** The keys of each object literal the bash schema is built from. */
const accepted = new Set(
	[/const bashSchemaBase = type\(\{([\s\S]*?)\n\}\);/, /const bashSchemaWithService = bashSchemaBase\.merge\(\{([\s\S]*?)\n\}\);/].flatMap(schema =>
		[...(schema.exec(source)?.[1] ?? "").matchAll(/^\t"?(\w+)\??"?:/gm)].map(key => key[1]!),
	),
);

/** The parameters `text` tells an agent to pass bash, as "`bash` with `a: 1`, `b: 2`" or "bash with a: 1, b: 2". */
function bashParameters(text: string): string[] {
	return [...text.matchAll(/`?\bbash`? with (`?\w+: [^.;)\n]*)/g)].flatMap(call => [...call[1]!.matchAll(/(?:^|[\s`,])(\w+): /g)].map(key => key[1]!));
}

test("reads the bash parameters a prompt names, quoted or not", () => {
	expect(accepted).toContain("command");
	expect(accepted).toContain("ready");
	expect(bashParameters("`bash` with `async: true`, `timeout: 0`, and a `notify`")).toEqual(["async", "timeout"]);
	expect(bashParameters("(bash with async: true, timeout: 0, and a notify)")).toEqual(["async", "timeout"]);
});

test("no prompt names a bash parameter the installed omp lacks", () => {
	const stale: string[] = [];
	for (const pattern of ["templates/omp/**/*.md", "templates/omp/agent/extensions/**/*.ts", ".agents/**/*.md", "web/**/*.{ts,tsx}", "src/**/*.ts"]) {
		for (const file of new Bun.Glob(pattern).scanSync({ cwd: root, dot: true })) {
			if (/\.test\.tsx?$/.test(file)) continue;
			for (const key of bashParameters(readFileSync(join(root, file), "utf8"))) if (!accepted.has(key)) stale.push(`${file}: ${key}`);
		}
	}
	expect(stale).toEqual([]);
});
