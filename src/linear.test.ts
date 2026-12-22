import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { NoLinearServer, parseLinearIssue, readLinearIssue } from "./linear";
import * as mcp from "./omp/mcp";

/** An issue in `RetrieveEntities`' answer as Linear's MCP server gives it for the fields the tab asks for. */
const answer = {
	id: "0f2108b6-4b45-4fc9-b372-6c0e9e5972dd",
	identifier: "ENG-3025",
	title: "Move our verification loop to the Claude Code model",
	url: "https://linear.app/yampa/issue/ENG-3025/move-our-verification-loop",
	status: "Backlog",
	statusType: "backlog",
	priority: "Medium",
	assignee: { id: "u1", name: "Maxence Maisonnat" },
	project: { id: "p1", name: "Verification" },
	team: { id: "t1", name: "Engineering", key: "ENG" },
	labels: [{ id: "l1", name: "Agents" }, { id: "l2", name: "CI" }],
	description:
		'Follows <issue id="0b1" label="ENG-3026" href="https://linear.app/yampa/issue/ENG-3026/x" /> and <pull-request id="7" label="#7449" href="https://github.com/yampa-ai/yampa/pull/7449" />; see <user id="u1" label="Maxence" />.',
	updatedAt: "2026-11-18T14:00:00.000Z",
};

describe("parseLinearIssue", () => {
	test("reads the issue's identifier, not its UUID, and names, and turns Linear's mention tags into links", () => {
		expect(parseLinearIssue(answer)).toEqual({
			id: "ENG-3025",
			title: "Move our verification loop to the Claude Code model",
			url: "https://linear.app/yampa/issue/ENG-3025/move-our-verification-loop",
			status: "Backlog",
			statusType: "backlog",
			priority: "Medium",
			assignee: "Maxence Maisonnat",
			project: "Verification",
			team: "Engineering",
			labels: ["Agents", "CI"],
			description: "Follows [ENG-3026](https://linear.app/yampa/issue/ENG-3026/x) and [#7449](https://github.com/yampa-ai/yampa/pull/7449); see Maxence.",
			updatedAt: Date.parse("2026-11-18T14:00:00.000Z"),
		});
	});

	test("leaves tags inside code, and tags Linear does not mention with, as written", () => {
		const tag = '<issue id="0b1" label="ENG-3026" href="https://linear.app/yampa/issue/ENG-3026/x" />';
		const description = `Run \`${tag}\`, then:\n\n\`\`\`html\n${tag}\n<br label="x" />\n\`\`\`\n\n<widget label="Chart" />`;
		expect(parseLinearIssue({ ...answer, description })?.description).toBe(description);
	});

	test("an issue without a priority, assignee, status, date, or description shows none", () => {
		const issue = parseLinearIssue({ identifier: "ENG-1", title: "Bare", url: "https://linear.app/yampa/issue/ENG-1", priority: "No priority", assignee: null, project: null });
		expect(issue).toMatchObject({ status: null, statusType: null, priority: null, assignee: null, project: null, labels: [], description: "", updatedAt: null });
	});

	test("an answer without an id, a title, or a link is no issue", () => {
		expect(parseLinearIssue({ ...answer, url: undefined })).toBeNull();
		expect(parseLinearIssue({ ...answer, identifier: "" })).toBeNull();
		expect(parseLinearIssue("Issue not found")).toBeNull();
	});
});

describe("readLinearIssue", () => {
	const server: mcp.McpServer = { name: "linear", url: "https://mcp.linear.app/mcp", credentialId: "mcp-oauth:linear", config: { type: "http", url: "https://mcp.linear.app/mcp" } };

	afterEach(() => mock.restore());

	test("asks the Linear server omp loads for the issue", async () => {
		spyOn(mcp, "findMcpServers").mockResolvedValue([server]);
		const call = spyOn(mcp, "callMcpTool").mockResolvedValue({ text: "entities:", structured: { entities: [answer] } });
		expect(await readLinearIssue("ENG-3025")).toMatchObject({ id: "ENG-3025", labels: ["Agents", "CI"] });
		expect(call).toHaveBeenCalledWith(server, "RetrieveEntities", expect.objectContaining({ entities: [{ type: "Issue", id: "ENG-3025" }] }));
	});

	test("an issue Linear does not know says so", async () => {
		spyOn(mcp, "findMcpServers").mockResolvedValue([server]);
		spyOn(mcp, "callMcpTool").mockResolvedValue({ text: "entities: []", structured: { entities: [] } });
		await expect(readLinearIssue("ENG-999999")).rejects.toThrow(new Error("Linear has no issue ENG-999999, or your sign-in cannot see it."));
	});

	test("without a Linear server in omp's config, the read says to add one", async () => {
		spyOn(mcp, "findMcpServers").mockResolvedValue([]);
		await expect(readLinearIssue("ENG-1")).rejects.toBeInstanceOf(NoLinearServer);
	});
});
