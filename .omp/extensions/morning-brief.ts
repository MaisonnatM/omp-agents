// Holds the morning brief's session until its reply is a brief that passed its check; `scripts/morning-brief/gate.ts` holds the decision.
// It lives in this repository, not in the starter kit, since only the routine of this Workspace writes briefs. Any other session is left alone.
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { briefDirIn, callRefusal, returnReply, settled } from "../../scripts/morning-brief/gate";

type Content = string | readonly { type: string; text?: string }[] | undefined;
const textOf = (content: Content): string => (typeof content === "string" ? content : (content ?? []).flatMap(block => (block.type === "text" ? [block.text ?? ""] : [])).join("\n"));

export default function morningBrief(pi: ExtensionAPI) {
	/** The folder of the brief this session writes, `null` for none, `undefined` while no prompt has come. */
	let dir: string | null | undefined;
	let returns = 0;
	const held = (ctx: ExtensionContext): string | null => {
		if (ctx.agent.kind === "sub") return null;
		if (dir === undefined) {
			const first = ctx.sessionManager.getBranch().find(entry => entry.type === "message" && entry.message.role === "user");
			if (first?.type === "message" && first.message.role === "user") dir = briefDirIn(textOf(first.message.content as Content));
		}
		return dir && !settled(dir) ? dir : null;
	};
	pi.on("session_switch", () => {
		dir = undefined;
		returns = 0;
	});

	pi.on("tool_call", (event, ctx) => {
		const brief = held(ctx);
		const reason = brief && callRefusal(brief, event.toolName, event.input as Record<string, unknown>);
		return reason ? { block: true, reason } : undefined;
	});

	pi.on("session_stop", (event, ctx) => {
		const brief = held(ctx);
		const last = event.last_assistant_message;
		// A provider's error or a stop by the user is no reply to judge; the turn that follows is.
		if (!brief || last?.role !== "assistant" || last.stopReason === "error" || last.stopReason === "aborted") return undefined;
		const additionalContext = returnReply(brief, textOf(last.content as Content), returns);
		if (additionalContext === undefined) return undefined;
		returns += 1;
		return { continue: true, additionalContext };
	});
}
