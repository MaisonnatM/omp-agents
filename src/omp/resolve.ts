/** Resolves omp only when called, so importing the installer's read-only planning helpers needs no installation. */
import { readFileSync, realpathSync, type Stats, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { errorText, isObject } from "../json";
import { OMP_INSTALL_COMMAND, OmpMissing } from "../shared/startup";

export const PACKAGE_NAME = "@oh-my-pi/pi-coding-agent";
/** What `scripts/omp-patch.ts` writes into the package it patched; a reinstall of the package removes it with the patches. */
export const PATCH_STAMP = "omp-agents-patches.json";
/** The compiled omp `scripts/omp-patch.ts` builds from the patched sources, inside the package it patched. */
export const PATCHED_BINARY = join("dist", "omp");
const VERSION_TIMEOUT_MS = 30_000;

/** The patched build `scripts/omp-patch.ts` installed: its omp version, the patch files applied, and the compiled binary's size and modification time. */
export interface PatchStamp {
	version: string;
	patches: string[];
	binary: { size: number; mtimeMs: number };
}

/** The omp package this process loads modules from, and the compiled `omp` on PATH when PATH runs one instead of that package. */
export interface OmpInstall {
	packageDir: string;
	version: string;
	/** The package's `omp` bin script, relative to `packageDir`. */
	script: string;
	compiled: { path: string; version: string } | null;
}

/** Reads fresh because omp update can replace the manifest while the dashboard runs. */
export function readManifest(path: string): Record<string, unknown> {
	let manifest: unknown;
	try {
		manifest = JSON.parse(readFileSync(path, "utf8"));
	} catch (err) {
		throw new Error(`could not read the package manifest ${path}: ${errorText(err)}`);
	}
	if (!isObject(manifest)) throw new Error(`${path} is not a package manifest`);
	return manifest;
}

function statOrNull(path: string): Stats | null {
	try {
		return statSync(path);
	} catch (err) {
		if (isObject(err) && (err.code === "ENOENT" || err.code === "ENOTDIR")) return null;
		throw err;
	}
}

const present = (path: string): boolean => statOrNull(path) !== null;

/** The package directory, and PATH's `omp` when it is not that package's script, which `omp update` leaves as a compiled binary. */
function findPackageDir(): { packageDir: string; compiled: string | null } {
	const override = process.env.OMP_PACKAGE_DIR;
	if (override) {
		if (!present(join(override, "package.json"))) throw new OmpMissing(`OMP_PACKAGE_DIR does not resolve an installed omp package: ${override}`);
		return { packageDir: override, compiled: null };
	}
	const bin = Bun.which("omp");
	if (!bin) throw new OmpMissing(`\`omp\` is not on PATH; install it with \`${OMP_INSTALL_COMMAND}\`, or set OMP_PACKAGE_DIR to its installed directory`);
	let resolved: string;
	try {
		resolved = realpathSync(bin);
	} catch (err) {
		if (isObject(err) && (err.code === "ENOENT" || err.code === "ENOTDIR")) throw new OmpMissing(`\`omp\` does not resolve an installed package: ${bin}`);
		throw err;
	}
	let dir = dirname(resolved);
	while (dir !== dirname(dir)) {
		const manifest = join(dir, "package.json");
		if (present(manifest) && readManifest(manifest).name === PACKAGE_NAME) return { packageDir: dir, compiled: null };
		dir = dirname(dir);
	}
	// omp update can replace Bun's link with a compiled binary beside Bun's global packages.
	const global = join(dirname(dirname(bin)), "install/global/node_modules", PACKAGE_NAME);
	if (present(join(global, "package.json"))) return { packageDir: global, compiled: resolved };
	throw new OmpMissing(`could not find ${PACKAGE_NAME} above ${bin}; set OMP_PACKAGE_DIR`);
}

let lastCompiled: { path: string; size: number; mtimeMs: number; version: string } | null = null;

/** The version a compiled omp prints for `--version`, as `omp/<version>`; asked again only once the file changes, since each launch of omp reads it. */
export function compiledVersion(path: string): string {
	const { size, mtimeMs } = statSync(path);
	if (lastCompiled?.path === path && lastCompiled.size === size && lastCompiled.mtimeMs === mtimeMs) return lastCompiled.version;
	const { stdout, stderr, exitCode } = Bun.spawnSync([path, "--version"], { stdout: "pipe", stderr: "pipe", timeout: VERSION_TIMEOUT_MS });
	const version = stdout.toString().match(/^omp\/(\S+)$/m)?.[1];
	if (exitCode !== 0 || !version) throw new Error(`\`${path} --version\` answered no omp version: ${(stderr.toString() || stdout.toString()).trim() || `exit ${exitCode}`}`);
	lastCompiled = { path, size, mtimeMs, version };
	return version;
}

/** Finds the installed omp package, and the version of PATH's compiled `omp` when there is one. */
export function locateOmp(): OmpInstall {
	const { packageDir, compiled } = findPackageDir();
	const path = join(packageDir, "package.json");
	const manifest = readManifest(path);
	const script = isObject(manifest.bin) ? manifest.bin.omp : undefined;
	if (typeof manifest.version !== "string" || typeof script !== "string") throw new Error(`${path} names no version or no \`omp\` bin; set OMP_PACKAGE_DIR to the installed ${PACKAGE_NAME} directory`);
	return { packageDir, version: manifest.version, script, compiled: compiled ? { path: compiled, version: compiledVersion(compiled) } : null };
}

/** The stamp `scripts/omp-patch.ts` left in this package, or `null` when it never patched it. */
export function readPatchStamp(packageDir: string): PatchStamp | null {
	const path = join(packageDir, PATCH_STAMP);
	if (!present(path)) return null;
	const stamp = readManifest(path);
	const { version, patches, binary } = stamp;
	if (typeof version !== "string" || !Array.isArray(patches) || !isObject(binary) || typeof binary.size !== "number" || typeof binary.mtimeMs !== "number") throw new Error(`${path} is not a patch stamp; rerun scripts/omp-patch.ts`);
	return { version, patches: patches.filter(name => typeof name === "string"), binary: { size: binary.size, mtimeMs: binary.mtimeMs } };
}

/** How this process runs omp, and why it is not the patched build when it should be. */
export interface OmpLaunch {
	command: string[];
	/** Set when PATH's compiled omp is newer than the package, so sessions run that binary while modules still load from the older package. */
	warning: string | null;
}

/**
 * The command that runs omp for this install, so sessions never run an omp older than the one on PATH:
 * PATH's compiled omp when the package is older than it; otherwise the compiled binary `scripts/omp-patch.ts` built
 * from the patched package, when its stamp still matches it and the package version, which reaches `ready` about 3×
 * faster than the bundle; otherwise the package's bundle.
 */
export function ompLaunchFor(install: OmpInstall, runtime: string = process.execPath): OmpLaunch {
	const { packageDir, version, script, compiled } = install;
	if (compiled && Bun.semver.order(version, compiled.version) < 0) {
		return {
			command: [compiled.path],
			warning: `the omp package at ${packageDir} is ${version}, older than the omp ${compiled.version} on PATH (${compiled.path}): sessions run ${compiled.version} without the runtime patches, and the dashboard reads ${version}'s modules. Install the matching package with \`bun install -g ${PACKAGE_NAME}@${compiled.version}\`, then reapply the patches with \`bun scripts/omp-patch.ts <omp checkout>\`.`,
		};
	}
	const stamp = readPatchStamp(packageDir);
	const binary = join(packageDir, PATCHED_BINARY);
	const built = stamp?.version === version ? statOrNull(binary) : null;
	if (built && stamp && built.size === stamp.binary.size && built.mtimeMs === stamp.binary.mtimeMs) return { command: [binary], warning: null };
	return { command: [runtime, join(packageDir, script)], warning: null };
}

let lastWarning: string | null = null;

/** Looks up the installed omp afresh, and logs a warning about it once rather than on each launch. */
export function resolveOmp(): { packageDir: string; version: string; command: string[] } {
	const install = locateOmp();
	const { command, warning } = ompLaunchFor(install);
	if (warning && warning !== lastWarning) console.warn(`omp-agents: ${warning}`);
	lastWarning = warning;
	return { packageDir: install.packageDir, version: install.version, command };
}
