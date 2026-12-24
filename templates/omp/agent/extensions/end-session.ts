// The `end_session` tool: lets an agent end its own session once its work is done, as the omp-agents dashboard's
// End session does, which also removes the git worktree it ran in. The request waits for the turn to finish, so the
// agent's last reply is saved, then goes to the dashboard's end inbox as `<session id>.json`; the dashboard server ends
// the session and removes the worktree through the same checks as its Worktrees tab. A new turn or an exit withdraws it.
// The request's `v` is the version of its shape, which the server checks. A session that holds a step of a project's
// plan it claimed and has not ticked is refused, so it ticks or releases that step before it ends; the dashboard's own
// End session is not.
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { claimsText, untickedClaims } from "./project/brief";
import { allProjects } from "./project/list";

const INBOX_DIR = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "omp-agents", "end-inbox");

export default function endSession(pi: ExtensionAPI) {
	// A subagent cannot end the session, so its requests leave out this tool's schema.
	pi.on("session_start", async (_event, ctx) => {
		if (ctx.agent.kind === "sub") await pi.setActiveTools(pi.getActiveTools().filter(name => name !== "end_session"));
	});
	const z = pi.zod;
	const params = z.object({});
	/** Whether this turn asked to end the session, which happens once it ends. */
	let asked = false;
	let sent: string | null = null;
	const withdraw = (): void => {
		if (sent) rmSync(sent, { force: true });
		sent = null;
	};

	pi.registerTool({
		loadMode: "essential",
		name: "end_session",
		label: "End session",
		description: [
			"Ends this session once your reply is done, as the omp-agents dashboard's End session does, and removes the git worktree you run in; its branch stays, and a dirty worktree stays too.",
			"Call it last, when the user asked you to end the session, when the merge they asked for is on the target branch and nothing else they asked for is left, or when your project brief tells you to end once your step's work lands; the work must be merged or pushed.",
			"Before you call it, if this session settled a decision, found a fact the code does not show, or learned a lesson from a mistake, and no project memory holds it yet, record it with project_memory; with nothing worth keeping, call it right away.",
			"Then give your final reply; it stays in the transcript.",
		].join(" "),
		parameters: params,
		async execute(_id, raw, _signal, _onUpdate, ctx) {
			if (!params.safeParse(raw).success) return { content: [{ type: "text", text: "Invalid end_session input." }], isError: true };
			if (ctx.agent.kind === "sub") return { content: [{ type: "text", text: "A subagent's session ends with its task." }], isError: true };
			const held = untickedClaims(allProjects(), ctx.sessionManager.getSessionId());
			if (held.length > 0) {
				const text = `This session still holds ${claimsText(held)}, not ticked, so it does not end. Once the work has landed, tick each with project_update and log one line on what you did; if the work is abandoned, release it with project_update's release and log why. Then call end_session again.`;
				return { content: [{ type: "text", text }], isError: true };
			}
			asked = true;
			return { content: [{ type: "text", text: "When this turn ends, the dashboard ends this session and removes its worktree. Give your final reply now." }] };
		},
	});

	pi.on("agent_start", () => {
		asked = false;
		withdraw();
	});
	pi.on("agent_end", (_event, ctx) => {
		if (!asked) return;
		const sessionId = ctx.sessionManager.getSessionId();
		mkdirSync(INBOX_DIR, { recursive: true });
		const temp = join(INBOX_DIR, `${sessionId}.tmp`);
		writeFileSync(temp, JSON.stringify({ v: 1, sessionId }));
		sent = join(INBOX_DIR, `${sessionId}.json`);
		renameSync(temp, sent);
		asked = false;
	});
	pi.on("session_shutdown", withdraw);
}
