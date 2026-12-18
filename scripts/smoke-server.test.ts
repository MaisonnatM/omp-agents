import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { HOSTNAME } from "../src/server/address";
import { portInUse, smokeEnv } from "./smoke-server";

describe("portInUse", () => {
	test("sees a server listening on the port, and the port free once it stops", async () => {
		const server = Bun.serve({ hostname: HOSTNAME, port: 0, fetch: () => new Response("") });
		const port = server.port as number;
		expect(await portInUse(port)).toBe(true);
		await server.stop(true);
		expect(await portInUse(port)).toBe(false);
	});
});

describe("smokeEnv", () => {
	test("drops injected git configuration and keeps the rest", () => {
		const env = smokeEnv(
			{
				PATH: "/usr/bin",
				GIT_CONFIG_COUNT: "1",
				GIT_CONFIG_KEY_0: "url./nonexistent/.insteadOf",
				GIT_CONFIG_VALUE_0: "https://github.com/",
				GIT_CONFIG_PARAMETERS: "'core.pager'='cat'",
				GIT_DIR: "/repo/.git",
			},
			"/Users/me",
		);
		expect(Object.keys(env).filter(key => key.startsWith("GIT_CONFIG"))).toEqual([]);
		expect(env.PATH).toBe("/usr/bin");
		expect(env.GIT_DIR).toBe("/repo/.git");
	});

	test("points gh at the user's own config, not an inherited one", () => {
		expect(smokeEnv({ GH_CONFIG_DIR: "/evals/fixture/gh" }, "/Users/me").GH_CONFIG_DIR).toBe(join("/Users/me", ".config", "gh"));
		expect(smokeEnv({ XDG_CONFIG_HOME: "/xdg" }, "/Users/me").GH_CONFIG_DIR).toBe(join("/xdg", "gh"));
	});
});
