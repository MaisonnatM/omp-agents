/**
 * The facts one morning brief is written from, and where the last brief sent stopped. Everything stays under
 * {@link BRIEFS_DIR}, which no sync carries. `gather.ts` is apart, since omp loads this file with the extension that
 * holds the brief, and an extension cannot load the omp packages gathering needs.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { atomicWriteTextSync } from "../../src/fs";
import { arrayOf, decoder, fields, isBoolean, isNumber, isString, parseJson, recordOf } from "../../src/json";
import { dataDir } from "../../src/paths";

/** One folder per brief, holding its facts, its draft with the sources, and what was sent, beside {@link State}. */
export const BRIEFS_DIR = join(dataDir, "morning-brief");

export interface RepoFacts {
	repo: string;
	path: string;
	/** Every commit of his since the last brief, merged branches' own included, so a line can cite it. */
	commits: string[];
	/** Those of `commits` that no version holds yet, in a repository whose changes reach its users by version. */
	unreleased: string[];
	/** The decision records those commits touch, by path. */
	decisions: string[];
	/** The ids of the sessions the facts name for this repository. */
	sessions: string[];
}

export interface Facts {
	/** The brief covers what happened from `from` to `to`, in ms since the epoch. */
	from: number;
	to: number;
	/** Whether this brief is a trial, which does not move the start of the next one. */
	rehearsal: boolean;
	/** The repositories he changed, in the order the routine names them. */
	repos: RepoFacts[];
	/** The default branch's tip of every repository read, by path, where the next brief starts. */
	heads: Record<string, string>;
}

/** Where the last brief sent stopped. */
interface State {
	until: number;
	heads: Record<string, string>;
}

const isRepoFacts = fields<RepoFacts>({ repo: isString, path: isString, commits: arrayOf(isString), unreleased: arrayOf(isString), decisions: arrayOf(isString), sessions: arrayOf(isString) });
export const parseFacts = decoder<Facts>(fields<Facts>({ from: isNumber, to: isNumber, rehearsal: isBoolean, repos: arrayOf(isRepoFacts), heads: recordOf(isString) }));
const parseState = decoder<State>(fields<State>({ until: isNumber, heads: recordOf(isString) }));

export const readJson = (path: string): unknown => (existsSync(path) ? parseJson(readFileSync(path, "utf8")) : null);

const stateFile = (briefs: string): string => join(briefs, "state.json");
export const readState = (briefs: string): State | null => parseState(readJson(stateFile(briefs)));

/** Starts the next brief where `facts` stops, unless a later one was already sent. */
export function saveState({ to, heads }: Pick<Facts, "to" | "heads">, briefs: string): void {
	if ((readState(briefs)?.until ?? 0) >= to) return;
	mkdirSync(briefs, { recursive: true, mode: 0o700 });
	atomicWriteTextSync(stateFile(briefs), `${JSON.stringify({ until: to, heads } satisfies State)}\n`);
}
