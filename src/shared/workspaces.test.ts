import { describe, expect, test } from "bun:test";
import { browseTarget } from "./workspaces";

describe("the folder typed text browses", () => {
	test("names none for a search that holds no separator", () => {
		expect(browseTarget("")).toBeNull();
		expect(browseTarget("code")).toBeNull();
	});

	test("browses the home folder for a bare ~, and under it for ~/", () => {
		expect(browseTarget("~")).toEqual({ dir: "~", filter: "" });
		expect(browseTarget("~/co")).toEqual({ dir: "~/", filter: "co" });
	});

	test("browses a root and the folders under it, on either system", () => {
		expect(browseTarget("/")).toEqual({ dir: "/", filter: "" });
		expect(browseTarget("C:\\")).toEqual({ dir: "C:\\", filter: "" });
		expect(browseTarget("C:\\Users\\ma")).toEqual({ dir: "C:\\Users\\", filter: "ma" });
	});

	test("cuts at the last separator of either kind", () => {
		expect(browseTarget("~/a\\b")).toEqual({ dir: "~/a\\", filter: "b" });
	});
});
