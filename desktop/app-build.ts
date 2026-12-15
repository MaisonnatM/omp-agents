/**
 * Whether the desktop shell, run from a checkout, runs older code than the checkout now holds, as after **Update
 * dashboard**, which restarts the server but not the app: the app built its code when it launched, so only a new launch
 * loads the commits since. Free of Electron, so a test runs it under Bun.
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { isObject } from "../src/json";

const run = promisify(execFile);

async function git(repo: string, ...args: string[]): Promise<string> {
	return (await run("git", ["-C", repo, ...args], { timeout: 10_000 })).stdout;
}

/** The commit `repo` has checked out; `null` when git cannot read it. */
export async function headOf(repo: string): Promise<string | null> {
	try {
		return (await git(repo, "rev-parse", "HEAD")).trim();
	} catch {
		return null;
	}
}

/**
 * The checkout's files the app's bundle was built from, relative to `repoDir` with `/` separators, as the metafile
 * `bun run build` writes in `desktopDir` lists them; `null` when it cannot be read, as after a build that wrote none.
 */
export async function bundleSources(metafile: string, desktopDir: string, repoDir: string): Promise<ReadonlySet<string> | null> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(await readFile(metafile, "utf8"));
	} catch {
		return null;
	}
	if (!isObject(parsed) || !isObject(parsed.inputs)) return null;
	const sources = new Set<string>();
	for (const input of Object.keys(parsed.inputs)) {
		const path = relative(repoDir, resolve(desktopDir, input)).split(sep).join("/");
		if (!path.startsWith("../") && !path.split("/").includes("node_modules")) sources.add(path);
	}
	return sources;
}

/**
 * Whether a change to `path`, relative to the checkout, reaches the app: any file in `desktop/` but a test, such as
 * `launch.ts`, which registers the app's link scheme, and any file its bundle was built from; every file when those are unknown.
 */
export function changesApp(path: string, sources: ReadonlySet<string> | null): boolean {
	if (sources === null) return true;
	if (path.startsWith("desktop/")) return !path.endsWith(".test.ts");
	return sources.has(path);
}

/** Follows the checkout the app launched from, to tell when its commits changed the app's own code. */
export class AppFreshness {
	readonly #repo: string;
	readonly #built: string;
	readonly #sources: ReadonlySet<string> | null;
	/** The checkout's commit the last check looked at. */
	#seen: string | null = null;
	#outdated: string | null = null;

	/** `built` is the commit the app launched on, and `sources` the files its bundle was built from, as {@link bundleSources} reads them. */
	constructor(repo: string, built: string, sources: ReadonlySet<string> | null) {
		this.#repo = repo;
		this.#built = built;
		this.#sources = sources;
	}

	/** The checkout's commit whose changes the running app lacks, once a check found one; `null` while the app is current. */
	get outdated(): string | null {
		return this.#outdated;
	}

	/**
	 * Looks at the checkout's commit, and answers it the first time a check finds it changed the app since launch, so the
	 * app tells it once per commit; else `null`. A commit git cannot compare with the launch's, such as after a force
	 * push, counts as a change.
	 */
	async check(): Promise<string | null> {
		const head = await headOf(this.#repo);
		if (head === null || head === this.#seen) return null;
		this.#seen = head;
		const outdated = head !== this.#built && (await this.#changed(head));
		if (this.#seen !== head) return null;
		this.#outdated = outdated ? head : null;
		return this.#outdated;
	}

	async #changed(head: string): Promise<boolean> {
		let paths: string[];
		try {
			paths = (await git(this.#repo, "diff", "--name-only", "-z", this.#built, head)).split("\0");
		} catch {
			return true;
		}
		return paths.some(path => path !== "" && changesApp(path, this.#sources));
	}
}
