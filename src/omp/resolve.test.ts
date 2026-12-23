import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ompCommand } from "./install";
import { compiledVersion, type OmpInstall, ompLaunchFor, PACKAGE_NAME, PATCH_STAMP, PATCHED_BINARY, type PatchStamp } from "./resolve";

const root = mkdtempSync(join(tmpdir(), "omp-agents-resolve-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

let packages = 0;
/** A package directory with a `dist/omp` binary and, when given, the stamp of it at `stampVersion`. */
function packageWithBinary(stampVersion: string | null): string {
	const packageDir = join(root, `pkg-${packages++}`);
	mkdirSync(join(packageDir, "dist"), { recursive: true });
	const binary = join(packageDir, PATCHED_BINARY);
	writeFileSync(binary, "#!/bin/sh\n");
	if (stampVersion !== null) {
		const { size, mtimeMs } = statSync(binary);
		const stamp: PatchStamp = { version: stampVersion, patches: ["omp-1.0.0-a.patch"], binary: { size, mtimeMs } };
		writeFileSync(join(packageDir, PATCH_STAMP), JSON.stringify(stamp));
	}
	return packageDir;
}

const installAt = (packageDir: string, compiled: OmpInstall["compiled"] = null): OmpInstall => ({ packageDir, version: "1.0.0", script: "dist/cli.js", compiled });

test("an unpatched package runs its bundle on this runtime", () => {
	const packageDir = packageWithBinary(null);
	expect(ompLaunchFor(installAt(packageDir), "/bun")).toEqual({ command: ["/bun", join(packageDir, "dist/cli.js")], warning: null });
});

test("the patched compiled binary runs while its stamp matches it and the package version", () => {
	const packageDir = packageWithBinary("1.0.0");
	expect(ompLaunchFor(installAt(packageDir), "/bun")).toEqual({ command: [join(packageDir, PATCHED_BINARY)], warning: null });
	expect(ompLaunchFor(installAt(packageDir, { path: "/bin/omp", version: "1.0.0" }), "/bun").command).toEqual([join(packageDir, PATCHED_BINARY)]);
});

test("a binary replaced since its stamp, or a stamp from another version, falls back to the bundle", () => {
	const replaced = packageWithBinary("1.0.0");
	writeFileSync(join(replaced, PATCHED_BINARY), "#!/bin/sh\nexit 0\n");
	expect(ompLaunchFor(installAt(replaced), "/bun").command).toEqual(["/bun", join(replaced, "dist/cli.js")]);
	const older = packageWithBinary("0.9.0");
	expect(ompLaunchFor(installAt(older), "/bun").command).toEqual(["/bun", join(older, "dist/cli.js")]);
});

test("a compiled omp on PATH newer than the package runs instead of it, with a warning naming both versions", () => {
	const packageDir = packageWithBinary("1.0.0");
	const launch = ompLaunchFor(installAt(packageDir, { path: "/bin/omp", version: "1.1.0" }), "/bun");
	expect(launch.command).toEqual(["/bin/omp"]);
	expect(launch.warning).toContain("is 1.0.0, older than the omp 1.1.0 on PATH (/bin/omp)");
	expect(launch.warning).toContain("bun install -g @oh-my-pi/pi-coding-agent@1.1.0");
});

test("a compiled omp on PATH older than the package leaves the package's own launch", () => {
	const packageDir = packageWithBinary(null);
	expect(ompLaunchFor(installAt(packageDir, { path: "/bin/omp", version: "0.9.0" }), "/bun")).toEqual({ command: ["/bun", join(packageDir, "dist/cli.js")], warning: null });
});

test("a reinstall that deletes the patched binary leaves the next launch the package's bundle", () => {
	const packageDir = packageWithBinary("1.0.0");
	writeFileSync(join(packageDir, "package.json"), JSON.stringify({ name: PACKAGE_NAME, version: "1.0.0", bin: { omp: "dist/cli.js" } }));
	const override = process.env.OMP_PACKAGE_DIR;
	process.env.OMP_PACKAGE_DIR = packageDir;
	try {
		expect(ompCommand()).toEqual([join(packageDir, PATCHED_BINARY)]);
		rmSync(join(packageDir, PATCHED_BINARY));
		rmSync(join(packageDir, PATCH_STAMP));
		expect(ompCommand()).toEqual([process.execPath, join(packageDir, "dist/cli.js")]);
	} finally {
		if (override === undefined) delete process.env.OMP_PACKAGE_DIR;
		else process.env.OMP_PACKAGE_DIR = override;
	}
});

test("a stamp that is not one throws naming it", () => {
	const packageDir = packageWithBinary(null);
	writeFileSync(join(packageDir, PATCH_STAMP), JSON.stringify({ version: "1.0.0" }));
	expect(() => ompLaunchFor(installAt(packageDir))).toThrow(`${join(packageDir, PATCH_STAMP)} is not a patch stamp`);
});

test("a compiled omp's version comes from its --version line", () => {
	// Windows runs no `#!/bin/sh` script; there the stand-in is a batch file, which Bun starts as it starts an executable.
	const program = (name: string, line: string): string => {
		const path = join(root, process.platform === "win32" ? `${name}.cmd` : name);
		writeFileSync(path, process.platform === "win32" ? `@echo ${line}\r\n` : `#!/bin/sh\necho ${line}\n`, { mode: 0o755 });
		return path;
	};
	expect(compiledVersion(program("fake-omp", "omp/2.3.4"))).toBe("2.3.4");
	expect(compiledVersion(program("fake-omp", "omp/2.3.10"))).toBe("2.3.10");
	expect(() => compiledVersion(program("silent-omp", "hello"))).toThrow("answered no omp version: hello");
});
