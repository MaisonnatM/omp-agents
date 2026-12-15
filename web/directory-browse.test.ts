import { describe, expect, test } from "bun:test";
import type { DirectoryListing } from "../src/shared/workspaces";
import { drillText, matchingFolders, typedDir } from "./directory-browse";

const home: DirectoryListing = {
	path: "/Users/me",
	entries: [
		{ name: "code", path: "/Users/me/code" },
		{ name: "Contracts", path: "/Users/me/Contracts" },
		{ name: ".config", path: "/Users/me/.config" },
		{ name: "Desktop", path: "/Users/me/Desktop" },
	],
};

describe("the folders a browsed directory shows", () => {
	test("keeps the names that start with the filter, in any case, and hides dot folders", () => {
		expect(matchingFolders(home, "co").map(folder => folder.name)).toEqual(["code", "Contracts"]);
		expect(matchingFolders(home, "").map(folder => folder.name)).toEqual(["code", "Contracts", "Desktop"]);
	});

	test("shows dot folders once the filter starts with a dot", () => {
		expect(matchingFolders(home, ".").map(folder => folder.name)).toEqual([".config"]);
	});
});

describe("browsing into a folder", () => {
	test("ends the folder's path with the separator of the computer that listed it", () => {
		expect(drillText(home, { name: "code", path: "/Users/me/code" })).toBe("/Users/me/code/");
		const windows: DirectoryListing = { path: "C:\\Users\\me", entries: [] };
		expect(drillText(windows, { name: "code", path: "C:\\Users\\me\\code" })).toBe("C:\\Users\\me\\code\\");
	});
});

describe("the directory typed text names", () => {
	test("drops the separator a drill left, but keeps a root whole", () => {
		expect(typedDir("~/code/")).toBe("~/code");
		expect(typedDir("C:\\Users\\")).toBe("C:\\Users");
		expect(typedDir("~/")).toBe("~");
		expect(typedDir("/")).toBe("/");
		expect(typedDir("C:\\")).toBe("C:\\");
		expect(typedDir("~/code/app")).toBe("~/code/app");
	});
});
