// Refuses an `ask` form that is long or pushes the user toward one answer; `real-choice/question.ts` holds the decision.
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { questionRefusal } from "./real-choice/question";

export default function realChoice(pi: ExtensionAPI) {
	pi.on("tool_call", event => {
		if (event.toolName !== "ask" || typeof event.input.html !== "string") return;
		const reason = questionRefusal(event.input.html);
		if (reason) return { block: true, reason };
	});
}
