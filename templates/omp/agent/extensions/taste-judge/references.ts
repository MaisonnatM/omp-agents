// Decides whether a session may ask the taste judge for a verdict: its assignment names a reference the session opened,
// and says what it borrows and what it adapts, since the user most often rejects a look invented from memory.
import { basename } from "node:path";
import type { ToolRun } from "../ship/checks";

export const JUDGE = "taste-judge";

const LABELS = ["Reference:", "Borrow:", "Adapt:"] as const;
const IMAGE = /[^\s`"'()]+\.(?:png|jpe?g|webp|gif)/gi;

/** Whether `run` looked at one of `images`, by file name, or asked a design library, whose answer shows its images. */
export function opensReference({ name, input, ok }: ToolRun, images: readonly string[]): boolean {
	if (!ok) return false;
	if (/mobbin|inspicado/i.test(name)) return true;
	const path = input.path;
	return name === "read" && typeof path === "string" && images.some(image => path.includes(basename(image)));
}

/** Why a `task` call may not spawn the taste judge yet, or `undefined` when it may or spawns none. */
export function judgeRefusal(input: Record<string, unknown>, runs: readonly ToolRun[]): string | undefined {
	const context = typeof input.context === "string" ? input.context : "";
	for (const task of Array.isArray(input.tasks) ? input.tasks : []) {
		if (task?.agent !== JUDGE) continue;
		const lines = `${context}\n${task.task ?? ""}`.split("\n").map(line => line.replace(/^[\s*-]+/, ""));
		const missing = LABELS.filter(label => !lines.some(line => line.startsWith(label) && line.length > label.length + 1));
		if (missing.length > 0) {
			return `The taste judge's assignment lacks ${missing.map(label => `a \`${label}\` line`).join(" and ")}: name the reference's address and the image you read of it, which structure you borrow, and what you change so it looks like this project.`;
		}
		const images = lines.filter(line => line.startsWith("Reference:")).flatMap(line => line.match(IMAGE) ?? []);
		if (!runs.some(run => opensReference(run, images))) {
			return "The taste judge waits for a reference this session looked at. Open one the project's guide names for this surface (`bun ~/.omp/agent/scripts/design-guide.ts show`) with `bun ~/.omp/agent/scripts/screenshot.ts <url>`, `read` its image, and name that image on the `Reference:` line.";
		}
	}
	return undefined;
}
