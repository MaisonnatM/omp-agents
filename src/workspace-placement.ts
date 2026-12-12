/**
 * Which workspace each session directory counts in: any directory of a repository, a linked worktree, a subfolder, or a test
 * repository nested in another checkout, counts in its outermost main checkout. Git is asked once per directory, and a directory
 * git no longer knows, gone or left behind by a removed worktree, waits for a main checkout seen since to claim it by its name,
 * so it never lists as a workspace of its own; one still gone after that never lists at all. A directory of the home folder outside
 * every repository, such as `~` or `~/tmp`, counts in the General workspace until a main checkout claims it.
 */
import { isInside } from "./shared/any-path";
import { existsSync } from "node:fs";
import { access } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { mainCheckoutOf, type WorktreeAt } from "./git";
import { mapLimit, PROBE_PARALLEL } from "./map-limit";
import { GENERAL_DIR, HOME, workspaceFor } from "./paths";
import { inAppData, type Workspace } from "./shared/workspaces";

/** The home folder, and the General workspace its directories outside every repository count in, `null` when that folder is missing. */
export interface GeneralPlacement {
	home: string;
	general: Workspace | null;
}

const DEFAULT_GENERAL: GeneralPlacement = { home: HOME, general: existsSync(GENERAL_DIR) ? workspaceFor(GENERAL_DIR) : null };

/**
 * The main checkout among `mains` whose worktrees a directory `cwd` git no longer knows was likely one of: worktree tools name
 * them after it, as `<main>-<branch>`, `<main>-wt/<branch>`, or `<main>.wt/<branch>`, where the longest match wins, so `app-web` beats `app` for
 * `app-web-fix`. Else, for a gone directory only, Codex's `<root>/<id>/<repository name>`: the one main checkout of that name,
 * none when two share it; a directory still there may be any folder that happens to share a repository's name.
 * `named`: the main checkouts of `mains` by their folder's name.
 */
function mainCheckoutOfStray(cwd: string, gone: boolean, mains: ReadonlyMap<string, unknown>, named: ReadonlyMap<string, readonly string[]>): string | null {
	for (let i = cwd.length - 1; i > 0; i--) {
		const char = cwd[i];
		if ((char === "-" || char === ".") && mains.has(cwd.slice(0, i))) return cwd.slice(0, i);
	}
	const same = gone ? named.get(basename(cwd)) : undefined;
	return same?.length === 1 ? same[0]! : null;
}

export class WorkspacePlacement {
	readonly #general: GeneralPlacement;

	constructor(general: GeneralPlacement = DEFAULT_GENERAL) {
		this.#general = general;
	}

	/**
	 * The workspace each directory git was asked about counts in, `null` when it counts in itself; a resolved workspace stays after
	 * its worktree is removed. A directory outside any repository is `null` here until a main checkout claims it.
	 */
	readonly #workspaces = new Map<string, Workspace | null>();
	/** Directories whose workspace a last server saved, which {@link place} asks git about again unless told to trust it. */
	readonly #restored = new Set<string>();
	/** {@link saved} has answers it did not hand over yet. */
	#unsaved = false;
	/** Directories outside any repository when git was asked, which no main checkout claimed yet, each with whether it was gone. */
	readonly #strays = new Map<string, boolean>();
	/** Strays added since the last claim, which the main checkouts known then may claim. */
	readonly #newStrays = new Set<string>();
	/** The main checkout of every repository an asked directory was in, each with the outermost main checkout it sits in. */
	readonly #mainCheckouts = new Map<string, Promise<string>>();
	/** The same main checkouts, by their folder's name. */
	readonly #mainsByName = new Map<string, string[]>();
	/** How many main checkouts the last claim knew: only a new one can claim a stray it did not. */
	#mainsClaimed = 0;

	/** The workspace `cwd` counts in as git last answered, the same object until that answer changes; `null` while git was not asked, or when it counts in itself. */
	at(cwd: string): Workspace | null {
		return this.#workspaces.get(cwd) ?? null;
	}

	/** The directory of the workspace `cwd` counts in: {@link at}'s, else `cwd` itself. */
	readonly cwdOf = (cwd: string): string => this.#workspaces.get(cwd)?.cwd ?? cwd;

	/** Whether `cwd` was gone when git was asked and no main checkout claimed it, so no list offers it as a workspace. */
	readonly gone = (cwd: string): boolean => this.#strays.get(cwd) === true;

	/**
	 * Take the workspaces {@link saved} handed a last server, each directory's, `null` for one that counts in itself, for the
	 * directories git was not asked about yet: they count there until git is asked again.
	 */
	restore(saved: ReadonlyMap<string, string | null>): void {
		for (const [cwd, outer] of saved) {
			if (this.#workspaces.has(cwd)) continue;
			this.#workspaces.set(cwd, outer === null ? null : outer === this.#general.general?.cwd ? this.#general.general : workspaceFor(outer));
			this.#restored.add(cwd);
			if (outer !== null && outer !== this.#general.general?.cwd && !this.#mainCheckouts.has(outer)) this.#addMain(outer, Promise.resolve(outer));
		}
	}

	/** Each directory's workspace as git answered or a last server saved, `null` for one that counts in itself, but no stray's, which git is asked about again; `null` when none changed since the last call. */
	saved(): Map<string, string | null> | null {
		if (!this.#unsaved) return null;
		this.#unsaved = false;
		const saved = new Map<string, string | null>();
		for (const [cwd, workspace] of this.#workspaces) if (!this.#strays.has(cwd)) saved.set(cwd, workspace?.cwd ?? null);
		return saved;
	}

	/**
	 * Ask `worktreeAt` which workspace each of `cwds` not asked about yet counts in, and each one a last server saved unless
	 * `trustSaved`; returns whether any workspace changed. A saved workspace stays when git no longer knows the directory, as one git answered does.
	 */
	async place(cwds: readonly string[], worktreeAt: (dir: string) => Promise<WorktreeAt | null>, trustSaved = false): Promise<boolean> {
		const unasked = [...new Set(cwds)].filter(cwd => !this.#workspaces.has(cwd) || (!trustSaved && this.#restored.has(cwd)));
		let placed = false;
		await mapLimit(unasked, PROBE_PARALLEL, async cwd => {
			const restored = this.#restored.delete(cwd);
			const before = this.#workspaces.get(cwd) ?? null;
			const at = await worktreeAt(cwd);
			if (restored && at === null && before !== null && before !== this.#general.general) return;
			const main = at && mainCheckoutOf(at);
			const gone = at === null && (await access(cwd).then(() => false, () => true));
			if (at === null) {
				this.#strays.set(cwd, gone);
				this.#newStrays.add(cwd);
			}
			const outer = main === null ? null : await this.#outermost(main, worktreeAt);
			const workspace = outer !== null && outer !== cwd ? workspaceFor(outer) : at === null && !gone ? this.#generalFor(cwd) : null;
			this.#unsaved = true;
			if (restored && (workspace?.cwd ?? null) === (before?.cwd ?? null)) return;
			this.#workspaces.set(cwd, workspace);
			if (workspace || restored) placed = true;
		});
		return this.#claimStrays() || placed;
	}

	/** {@link cwdOf} once `worktreeAt` placed `cwd`, so a worktree not asked about yet counts in its main checkout too. */
	async workspaceOf(cwd: string, worktreeAt: (dir: string) => Promise<WorktreeAt | null>): Promise<string> {
		await this.place([cwd], worktreeAt);
		return this.cwdOf(cwd);
	}

	/** The outermost main checkout `main` sits in, `main` itself when no other repository holds it; git is asked once per main checkout. */
	#outermost(main: string, worktreeAt: (dir: string) => Promise<WorktreeAt | null>): Promise<string> {
		let outer = this.#mainCheckouts.get(main);
		if (outer === undefined) {
			const parent = dirname(main);
			outer =
				parent === main
					? Promise.resolve(main)
					: worktreeAt(parent).then(at => {
							const held = at && mainCheckoutOf(at);
							return held === null ? main : this.#outermost(held, worktreeAt);
						});
			this.#addMain(main, outer);
		}
		return outer;
	}

	#addMain(main: string, outer: Promise<string>): void {
		this.#mainCheckouts.set(main, outer);
		const name = basename(main);
		const named = this.#mainsByName.get(name);
		if (named) named.push(main);
		else this.#mainsByName.set(name, [main]);
	}

	/** The General workspace for `cwd`, a directory still there outside every repository: one of the home folder's, not in an app's data. */
	#generalFor(cwd: string): Workspace | null {
		const { home, general } = this.#general;
		const inHome = cwd === home || isInside(cwd, home);
		return general !== null && cwd !== general.cwd && inHome && !inAppData(cwd) ? general : null;
	}

	/** Count each stray directory that a known main checkout claims in that checkout; returns whether any was claimed. */
	#claimStrays(): boolean {
		const grew = this.#mainCheckouts.size !== this.#mainsClaimed;
		this.#mainsClaimed = this.#mainCheckouts.size;
		const candidates = grew ? [...this.#strays.keys()] : [...this.#newStrays];
		this.#newStrays.clear();
		let claimed = false;
		for (const cwd of candidates) {
			const gone = this.#strays.get(cwd);
			if (gone === undefined) continue;
			const main = mainCheckoutOfStray(cwd, gone, this.#mainCheckouts, this.#mainsByName);
			if (main === null) continue;
			this.#strays.delete(cwd);
			this.#workspaces.set(cwd, workspaceFor(main));
			this.#unsaved = true;
			claimed = true;
		}
		return claimed;
	}
}
