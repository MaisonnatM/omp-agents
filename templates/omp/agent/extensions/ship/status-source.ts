// Where ship reads a PR's status from: the dashboard server, which reads each PR once for every session that follows it,
// so twenty ship sessions spend GitHub's quota as one. The server imports this module too, so one copy names the route.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { quotaExhausted } from "../github/access";
import { CONFIG_DIR, readJson } from "../inbox/client";

/** How old a status ship read may be and still advance a stage while GitHub's quota is spent. */
export const QUOTA_GRACE_MS = 10 * 60_000;

/**
 * Why a stage that needs the current status may not advance, given the last read's `failure` and the age of the last good read, or `undefined`.
 * A spent quota is no news about the PR, so a status read in the last {@link QUOTA_GRACE_MS} still holds; any other failure, or an older status, refuses.
 */
export function staleStatusRefusal(failure: string | undefined, readAgeMs: number | undefined): string | undefined {
	if (!failure) return undefined;
	if (quotaExhausted(failure) && readAgeMs !== undefined && readAgeMs <= QUOTA_GRACE_MS) return undefined;
	return `Cannot advance using stale GitHub status: ${failure}`;
}

/** The dashboard route answering a PR's `pullRequest` as `PR_QUERY` reads it; `fresh=1` reads GitHub again rather than the answer the server keeps. */
export const SHIP_STATUS_PATH = "/api/pull-request/ship-status";

/** The file the dashboard that owns this computer's unattended work publishes its pid and port in, under the config directory. */
export const SERVER_LOCK = "server.lock";

/** How long the dashboard waits on gh for a PR's status, queued behind its other reads, before it answers that gh is busy. */
export const DASHBOARD_ANSWER_MS = 30_000;

/** How long ship waits on the dashboard, which answers within {@link DASHBOARD_ANSWER_MS}, so a timeout here means the dashboard itself is stuck. */
const DASHBOARD_TIMEOUT_MS = 45_000;

export interface Dashboard {
	origin: string;
	token: string;
}

/** The `pullRequest` of a `PR_QUERY` answer, or `undefined` when it holds none. */
export function pullRequestOf(answer: unknown): unknown {
	const data = answer && typeof answer === "object" && "data" in answer ? answer.data : undefined;
	const repository = data && typeof data === "object" && "repository" in data ? data.repository : undefined;
	return repository && typeof repository === "object" && "pullRequest" in repository ? repository.pullRequest : undefined;
}

/** The dashboard that publishes its port in `dir`, with the token it admits, or `undefined` when none does. */
export function runningDashboard(dir = CONFIG_DIR): Dashboard | undefined {
	const lock = readJson(join(dir, SERVER_LOCK));
	const port = lock && typeof lock === "object" && "port" in lock ? lock.port : undefined;
	if (typeof port !== "number" || !Number.isSafeInteger(port) || port <= 0) return undefined;
	let token: string;
	try {
		token = readFileSync(join(dir, "token"), "utf8").trim();
	} catch {
		return undefined;
	}
	return token ? { origin: `http://127.0.0.1:${port}`, token } : undefined;
}

/** What the dashboard answered for a PR's status: the `pullRequest`, why it could not read it, or `unreachable` when nothing listens at its address. */
export type DashboardRead = { pullRequest: unknown } | { failure: string } | { unreachable: true };

/** PR `pr` of `repo`, `owner/name`, as `dashboard` reads it; `fresh` makes it read GitHub again, for a stage that needs the current status. */
export async function readFromDashboard(dashboard: Dashboard, repo: string, pr: number, fresh: boolean): Promise<DashboardRead> {
	const [owner, name] = repo.split("/");
	const url = new URL(SHIP_STATUS_PATH, dashboard.origin);
	url.search = new URLSearchParams({ owner: owner ?? "", repo: name ?? "", number: String(pr), ...(fresh ? { fresh: "1" } : {}) }).toString();
	let response: Response;
	try {
		response = await fetch(url, { headers: { authorization: `Bearer ${dashboard.token}` }, signal: AbortSignal.timeout(DASHBOARD_TIMEOUT_MS) });
	} catch (error) {
		if (error instanceof Error && error.name === "TimeoutError") return { failure: `The dashboard did not answer within ${DASHBOARD_TIMEOUT_MS / 1000}s.` };
		return { unreachable: true };
	}
	let body: unknown;
	try {
		body = await response.json();
	} catch {
		body = undefined;
	}
	if (response.ok) return { pullRequest: body };
	const error = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : `HTTP ${response.status}`;
	return { failure: `The dashboard could not read the PR's status: ${error}` };
}
