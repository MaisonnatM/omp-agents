import { expect, test } from "bun:test";
import { isAbsoluteDir, isInside, segmentsOf } from "./any-path";
import { displayPathIn, inAppData, inTempDir, workspaceName } from "./workspaces";

test("a Windows directory is absolute, and a drive-relative or relative one is not", () => {
	expect(["C:\\code\\app", "c:/code", "\\\\nas\\code", "/code"].map(isAbsoluteDir)).toEqual([true, true, true, true]);
	expect(["C:app", "code\\app", "", "~/code"].map(isAbsoluteDir)).toEqual([false, false, false, false]);
});

test("a directory holds what is under it, not a sibling that starts with its name", () => {
	expect(isInside("C:\\code\\app", "C:\\code")).toBe(true);
	expect(isInside("C:\\codex", "C:\\code")).toBe(false);
	expect(isInside("/code\\x", "/code")).toBe(false);
});

test("a Windows workspace shows its folder's name, and ~/ in the home directory", () => {
	expect(segmentsOf("C:\\code\\my app")).toEqual(["C:", "code", "my app"]);
	expect(workspaceName("C:\\code\\my app")).toBe("my app");
	expect(displayPathIn("C:\\Users\\me\\code", "C:\\Users\\me")).toBe("~/code");
	expect(displayPathIn("D:\\work", "C:\\Users\\me")).toBe("D:\\work");
});

test("Windows's temp and app data directories are no workspaces", () => {
	expect(inTempDir("C:\\Users\\me\\AppData\\Local\\Temp\\x")).toBe(true);
	expect(inAppData("C:\\Users\\me\\AppData\\Roaming\\x")).toBe(true);
	expect([inTempDir("C:\\code\\Temp"), inAppData("C:\\code\\app")]).toEqual([false, false]);
});
