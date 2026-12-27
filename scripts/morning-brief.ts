/**
 * The morning brief's command: gathers what the user changed since the last brief, and checks the brief written from it.
 *
 *   bun scripts/morning-brief.ts gather --mine <pattern> [--versioned <name>]... [--since <date>] <repository>...
 *   bun scripts/morning-brief.ts check <folder>
 *
 * `gather` exits {@link NEWS} when there is a brief to write, so its routine, whose command starts a session only when it
 * fails, starts none on a day without change. `--versioned` names a repository whose changes reach its users with a
 * version tag, so the brief tells what no version holds yet. `--since` rehearses a brief from that date and leaves the real ones alone.
 * `check` prints the brief to send, or exits 1 with why it may not be sent; `.omp/extensions/morning-brief.ts` holds the
 * session to it.
 */
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { checked } from "./morning-brief/gate";
import { gather } from "./morning-brief/gather";

/** The exit code that hands the facts to a session. */
const NEWS = 10;
const USAGE = "Usage: bun scripts/morning-brief.ts gather --mine <pattern> [--versioned <name>]... [--since <date>] <repository>... | check <folder>";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { mine: { type: "string" }, since: { type: "string" }, versioned: { type: "string", multiple: true } } });
const [action, ...rest] = positionals;

if (action === "check" && rest.length === 1) {
	const result = checked(resolve(rest[0]!));
	console.log("text" in result ? result.text : result.faults.map(fault => `- ${fault}`).join("\n"));
	process.exit("text" in result ? 0 : 1);
}

const since = values.since === undefined ? undefined : Date.parse(values.since);
if (action !== "gather" || rest.length === 0 || !values.mine || Number.isNaN(since)) {
	console.error(USAGE);
	process.exit(2);
}
const found = await gather({ repos: rest, mine: new RegExp(values.mine, "i"), versioned: values.versioned, now: Date.now(), since });
if (!found) {
	console.log("No repository changed since the last brief.");
	process.exit(0);
}
console.log(`morning-brief: ${found.dir}`);
console.log(`Changed: ${found.facts.repos.map(({ repo, commits }) => `${repo} (${commits.length} commits)`).join(", ")}. The facts are in ${found.dir}/facts.md.`);
process.exit(NEWS);
