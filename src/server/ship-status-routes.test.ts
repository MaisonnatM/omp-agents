import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "bun";
import { OwnerLock } from "../../templates/omp/agent/extensions/github/owner-lock";
import { GitHubQuotaError } from "../../templates/omp/agent/extensions/github/access";
import { readFromDashboard, runningDashboard, SERVER_LOCK, SHIP_STATUS_PATH } from "../../templates/omp/agent/extensions/ship/status-source";
import { shipStatusReader } from "../ship-status";
import type { PullRequest } from "../shared/github";
import { guardsFor } from "./http";
import { type Handler, routeKit } from "./route-kit";
import { shipStatusRoutes } from "./ship-status-routes";

const TOKEN = "dashboard-token";
/** A PR status as `PR_QUERY` reads it, trimmed to what this contract passes through untouched. */
const STATUS = { state: "OPEN", isDraft: false, headRefOid: "head", reviewThreads: { nodes: [], pageInfo: { hasNextPage: false } } };

/** The PRs GitHub was asked for, and what it answers: the status, or the error it throws. */
let asked: PullRequest[] = [];
let github: () => Promise<unknown> = async () => STATUS;
let handler: Handler;
let server: Server<unknown>;
let dir: string;

beforeAll(() => {
	server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req, srv) => handler(req, srv) });
	dir = mkdtempSync(join(tmpdir(), "ship-status-"));
	// The lock the dashboard publishes its port in, written as the server writes it, and its token.
	new OwnerLock(join(dir, SERVER_LOCK), server.port!).acquire();
	writeFileSync(join(dir, "token"), `${TOKEN}\n`);
});
afterAll(() => {
	server.stop(true);
	rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
	asked = [];
	github = async () => STATUS;
});

/** A server whose GitHub reads go through `github`, kept as the dashboard keeps them. */
function serve(): void {
	const read = shipStatusReader(async pr => {
		asked.push(pr);
		return github();
	});
	handler = shipStatusRoutes(routeKit(guardsFor(server.port!, TOKEN)), read)[SHIP_STATUS_PATH]!.GET!;
}

test("ship finds the dashboard by its server lock and token", () => {
	expect(runningDashboard(dir)).toEqual({ origin: `http://127.0.0.1:${server.port}`, token: TOKEN });
	expect(runningDashboard(join(dir, "missing"))).toBeUndefined();
});

test("sessions polling one PR share one GitHub read, and a fresh read asks GitHub again", async () => {
	serve();
	const dashboard = runningDashboard(dir)!;
	expect(await readFromDashboard(dashboard, "me/app", 7, false)).toEqual({ pullRequest: STATUS });
	expect(await readFromDashboard(dashboard, "me/app", 7, false)).toEqual({ pullRequest: STATUS });
	expect(asked).toEqual([{ owner: "me", repo: "app", number: 7 }]);
	github = async () => ({ ...STATUS, headRefOid: "pushed" });
	expect(await readFromDashboard(dashboard, "me/app", 7, true)).toEqual({ pullRequest: { ...STATUS, headRefOid: "pushed" } });
	// The fresh answer is the one the server keeps for the polls after it.
	expect(await readFromDashboard(dashboard, "me/app", 7, false)).toEqual({ pullRequest: { ...STATUS, headRefOid: "pushed" } });
	expect(asked).toHaveLength(2);
});

test("a GitHub refusal reaches ship as a failure naming it, so ship does not read GitHub itself", async () => {
	serve();
	const resetAt = Date.now() + 60_000;
	github = async () => {
		throw new GitHubQuotaError("graphql", resetAt);
	};
	const read = await readFromDashboard(runningDashboard(dir)!, "me/app", 7, false);
	expect(read).toEqual({ failure: `The dashboard could not read the PR's status: ${new GitHubQuotaError("graphql", resetAt).message}` });
});

test("the route refuses a request without the dashboard's token", async () => {
	serve();
	const read = await readFromDashboard({ ...runningDashboard(dir)!, token: "wrong" }, "me/app", 7, false);
	expect("failure" in read).toBe(true);
	expect(asked).toEqual([]);
});

test("a dashboard that no longer listens is unreachable, so ship reads GitHub itself", async () => {
	const closed = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const origin = `http://127.0.0.1:${closed.port}`;
	closed.stop(true);
	expect(await readFromDashboard({ origin, token: TOKEN }, "me/app", 7, false)).toEqual({ unreachable: true });
});
