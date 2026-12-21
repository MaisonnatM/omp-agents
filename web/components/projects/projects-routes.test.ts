import { expect, test } from "bun:test";
import { hashForMachineProject, hashForProject, routeFromHash } from "../../routing";

test("project routes list every project or open one, and round-trip", () => {
	expect(hashForProject(null)).toBe("#projects");
	expect(routeFromHash("#projects")).toEqual({ kind: "page", page: { kind: "projects", open: null } });
	expect(hashForProject("p 1")).toBe("#projects/p%201");
	expect(routeFromHash("#projects/p%201")).toEqual({ kind: "page", page: { kind: "projects", open: "p 1" } });
});

test("a paired machine's project has its own address, which never reads as this computer's project of the same id", () => {
	expect(hashForMachineProject("windows-home", "p 1")).toBe("#projects/p%201?machine=windows-home");
	expect(routeFromHash("#projects/p%201?machine=windows-home")).toEqual({ kind: "page", page: { kind: "projects", open: "p 1", machine: "windows-home" } });
	expect(routeFromHash("#projects?machine=windows-home")).toEqual({ kind: "page", page: { kind: "projects", open: null } });
});
