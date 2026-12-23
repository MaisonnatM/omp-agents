// Holds the taste judge back until the session has looked at the design reference its assignment names;
// `taste-judge/references.ts` holds the decision.
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { type ToolRun, toolRuns } from "./ship/checks";
import { judgeRefusal } from "./taste-judge/references";

export default function tasteJudge(pi: ExtensionAPI) {
	// The session branch never holds a call an eval cell made, so the reads this session saw finish are kept too.
	const seen: ToolRun[] = [];

	pi.on("tool_result", event => {
		if (event.toolName === "read" || /mobbin|inspicado/i.test(event.toolName)) seen.push({ name: event.toolName, input: event.input, ok: !event.isError });
	});

	pi.on("tool_call", (event, ctx) => {
		if (event.toolName !== "task") return;
		const reason = judgeRefusal(event.input, [...toolRuns(ctx.sessionManager.getBranch()), ...seen]);
		if (reason) return { block: true, reason };
	});
}
