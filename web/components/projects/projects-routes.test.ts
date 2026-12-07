import { expect, test } from "bun:test";
import { hashForProject, routeFromHash } from "../../routing";

test("project routes list every project or open one, and round-trip", () => {
	expect(hashForProject(null)).toBe("#projects");
	expect(routeFromHash("#projects")).toEqual({ kind: "page", page: { kind: "projects", open: null } });
	expect(hashForProject("p 1")).toBe("#projects/p%201");
	expect(routeFromHash("#projects/p%201")).toEqual({ kind: "page", page: { kind: "projects", open: "p 1" } });
});
