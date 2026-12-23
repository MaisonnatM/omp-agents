/**
 * Brings the omp package up to the compiled `omp` on PATH, which omp's own update replaces alone, so sessions run with
 * the runtime patches again: installs the package at the binary's version, then runs `scripts/omp-patch.ts` on it.
 * Only versions `patches/` holds patches for are installed. The version being installed is kept in a file until its
 * patches are in, so a server that starts after a run was cut short patches the package that run left unpatched.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { errorText } from "../json";
import { patchesFor } from "../omp/patches";
import { locateOmp, type OmpInstall, PACKAGE_NAME, readManifest, readPatchStamp } from "../omp/resolve";
import { dataDir, HOME } from "../paths";
import { removeTree, run, type RunOptions } from "../proc";

export interface OmpPackageDeps {
	locate(): OmpInstall;
	/** The patch files for an omp version. */
	patchesFor(version: string): string[];
	/** Installs the omp package at `version`, leaving PATH's compiled omp in place. */
	install(version: string): Promise<void>;
	/** Patches the installed package, which is at `version`. */
	patch(version: string): Promise<void>;
	/** Why unattended work waits now, or `null` when it may start. */
	holdsUnattended(): string | null;
	/** The file that names the version whose install or patches are not finished. */
	pendingFile: string;
}

export class OmpPackage {
	readonly #deps: OmpPackageDeps;
	/** The versions this server tried, so one that fails waits for the next start of the server. */
	readonly #tried = new Set<string>();
	#running = false;
	#lastError: string | null = null;

	constructor(deps: OmpPackageDeps) {
		this.#deps = deps;
	}

	/** Installs and patches the package when it is due; only the server that holds the owner lock calls it. Never rejects. */
	async tick(): Promise<void> {
		if (this.#running) return;
		this.#running = true;
		try {
			const due = this.#due();
			if (!due || this.#tried.has(due.version) || this.#deps.holdsUnattended() !== null) return;
			const { version } = due;
			this.#tried.add(version);
			console.log(`omp-agents: bringing the omp package to ${version} with its runtime patches`);
			if (due.install) {
				mkdirSync(dirname(this.#deps.pendingFile), { recursive: true });
				writeFileSync(this.#deps.pendingFile, version);
				await this.#deps.install(version);
			}
			await this.#deps.patch(version);
			rmSync(this.#deps.pendingFile, { force: true });
			console.log(`omp-agents: the omp package is ${version} with its runtime patches; restart omp-agents to load its modules`);
		} catch (error) {
			const why = errorText(error);
			if (why !== this.#lastError) console.error(`omp-agents: could not bring the omp package up to date: ${why}`);
			this.#lastError = why;
		} finally {
			this.#running = false;
		}
	}

	/** The version to patch, and whether to install it first; `null` when the package needs neither. */
	#due(): { version: string; install: boolean } | null {
		const { packageDir, version, compiled } = this.#deps.locate();
		if (compiled && Bun.semver.order(version, compiled.version) < 0) return this.#deps.patchesFor(compiled.version).length > 0 ? { version: compiled.version, install: true } : null;
		const { pendingFile } = this.#deps;
		if (!existsSync(pendingFile)) return null;
		if (readFileSync(pendingFile, "utf8") === version && readPatchStamp(packageDir)?.version !== version && this.#deps.patchesFor(version).length > 0) return { version, install: false };
		rmSync(pendingFile, { force: true });
		return null;
	}
}

const OMP_REPOSITORY = "https://github.com/can1357/oh-my-pi";
const PATCH_SCRIPT = join(import.meta.dir, "..", "..", "scripts", "omp-patch.ts");
const WORK_DIR = join(dataDir, "omp-package");
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
/** The patch script installs omp's dependencies, runs the patches' tests, and compiles omp. */
const PATCH_TIMEOUT_MS = 45 * 60_000;

/** Runs `argv`, and throws the end of its output when it fails. */
async function step(argv: string[], opts: RunOptions): Promise<void> {
	const { stdout, stderr, code } = await run(argv, { ...opts, child: true });
	if (code === 0) return;
	const tail = Bun.stripANSI(`${stdout}\n${stderr}`).split("\n").filter(line => line.trim()).slice(-12).join("\n");
	throw new Error(`\`${argv.join(" ")}\` exited ${code}${tail && `:\n${tail}`}`);
}

/** Puts the compiled omp saved at `kept` back at `bin` when `bun install -g` replaced it with the package's link. */
function restoreBinary(bin: string, kept: string): void {
	if (!existsSync(kept)) return;
	let replaced: boolean;
	try {
		replaced = locateOmp().compiled === null;
	} catch {
		// `bin` is gone or leads nowhere.
		replaced = true;
	}
	if (replaced) renameSync(kept, bin);
	else rmSync(kept);
}

/** Installs into the Bun global directory `bin` belongs to, the one {@link locateOmp} reads, whatever this server's Bun is set to. */
async function installPackage(version: string): Promise<void> {
	const bin = Bun.which("omp");
	if (!bin) throw new Error("`omp` is not on PATH");
	const global = join(dirname(dirname(bin)), "install", "global");
	const kept = `${bin}.omp-agents-kept`;
	copyFileSync(bin, kept);
	try {
		// Not stopped with the server: an install cut short could leave no omp package at all.
		await step([process.execPath, "install", "-g", `${PACKAGE_NAME}@${version}`], { cwd: HOME, timeoutMs: DOWNLOAD_TIMEOUT_MS, env: { BUN_INSTALL_GLOBAL_DIR: global, BUN_INSTALL_BIN: dirname(bin) } });
	} finally {
		restoreBinary(bin, kept);
	}
	const installed = readManifest(join(global, "node_modules", PACKAGE_NAME, "package.json")).version;
	if (installed !== version) throw new Error(`bun install left the omp package at ${String(installed)}, not ${version}`);
}

/** Patches the installed package from a clone of omp's sources made for this run and removed after it. */
async function patchPackage(version: string, signal: AbortSignal): Promise<void> {
	const bin = Bun.which("omp");
	// A server that stopped during the install left the compiled omp aside.
	if (bin) restoreBinary(bin, `${bin}.omp-agents-kept`);
	const checkout = join(WORK_DIR, "source");
	await removeTree(checkout);
	try {
		await step(["git", "clone", "--quiet", "--depth", "1", "--branch", `v${version}`, OMP_REPOSITORY, checkout], { timeoutMs: DOWNLOAD_TIMEOUT_MS, signal, env: { GIT_TERMINAL_PROMPT: "0" } });
		await step([process.execPath, PATCH_SCRIPT, checkout], { cwd: HOME, timeoutMs: PATCH_TIMEOUT_MS, signal });
	} finally {
		await removeTree(checkout);
	}
}

/** The {@link OmpPackage} of the omp on PATH; `stopping` aborts as the server stops. */
export const ompPackage = (holdsUnattended: () => string | null, stopping: AbortSignal): OmpPackage =>
	new OmpPackage({ locate: locateOmp, patchesFor, install: installPackage, patch: version => patchPackage(version, stopping), holdsUnattended, pendingFile: join(WORK_DIR, "pending") });
