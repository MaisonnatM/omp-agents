// Relaunches the agent when a reply ends without a valid proof of the code it changed: the check asked for did not run, failed, or passed
// before the files last changed. It stops after the same failure twice or three runs, counted here and never by the model.
// Beside a user's message it tells the agent of a pass their report disputes, or that the files have outdated, before a reply rests on it.
// A relaunch never lets the agent write over a file that changed outside the session between two turns; a failure there goes to the user.
// /ship and `land` ask for their own proof, so it leaves them alone, as it does subagents, reviews, and questions to the user.
// omp's `session_stop` is the one event whose answer continues a turn; `continue` keeps omp's own cap of eight continuations, which `decision: "block"` skips.
// OMP_RECHECK turns it on, for the checkouts it lists, separated like PATH; unset or empty, it does nothing.
// It leaves `recheck-state` entries in the session file, which the model never sees: that it is on, and each time it gives up.
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import type { Outcome, Trace } from "./recheck/runs";
import { Watch } from "./recheck/watch";
import { STATE_ENTRY } from "./ship/stages";

const ENTRY = "recheck-state";

type Content = string | readonly { type: string; text?: string }[] | undefined;
const textOf = (content: Content) => (typeof content === "string" ? content : (content ?? []).flatMap(block => (block.type === "text" ? [block.text ?? ""] : [])).join("\n"));

interface Job {
	id?: string;
	jobId?: string;
	status?: string;
	exitCode?: number;
}

/** What a settled background job shows; only omp's own exit notice tells a failed one's code, and a batch's shared text tells no job's result. */
function jobOutcome(job: Job, text: string): Outcome {
	const noticed = text.match(/\bexit(?:ed with)? code:? (\d+)/i)?.[1];
	return { exit: job.exitCode ?? (noticed === undefined ? (job.status === "completed" ? 0 : undefined) : Number(noticed)), text };
}

/** Whether a /ship run is under way on the session's branch, whose stages already refuse an unproven change. */
function shipping(ctx: ExtensionContext): boolean {
	const last = ctx.sessionManager.getBranch().findLast(entry => entry.type === "custom" && entry.customType === STATE_ENTRY);
	const data = last?.type === "custom" ? (last.data as { stage?: string; stopped?: boolean } | undefined) : undefined;
	return data?.stage !== undefined && data.stage !== "merged" && data.stopped !== true;
}

export default function recheck(pi: ExtensionAPI) {
	const scope = (process.env.OMP_RECHECK ?? "").split(delimiter).filter(Boolean).flatMap(path => {
		try {
			return [realpathSync(path.replace(/^~(?=\/|$)/, homedir()))];
		} catch {
			return [];
		}
	});
	if (scope.length === 0) return;

	let watch = new Watch(scope);
	let reply = { text: "", stopReason: "" };
	let turn: Promise<unknown> = Promise.resolve();
	/** Runs `step` after the steps before it, so a message is heard before the call it leads to is weighed; a subagent's session is left alone. */
	const inOrder = <T>(ctx: ExtensionContext, step: () => Promise<T>): Promise<T | undefined> => {
		if (ctx.agent.kind === "sub") return Promise.resolve(undefined);
		const run = turn.then(step);
		turn = run.catch(() => {});
		return run;
	};
	const reset = () => {
		watch = new Watch(scope);
	};
	pi.on("session_switch", reset);
	pi.on("session_branch", reset);
	pi.on("session_tree", reset);

	pi.on("before_agent_start", (event, ctx) =>
		inOrder(ctx, async () => {
			if (!ctx.sessionManager.getBranch().some(entry => entry.type === "custom" && entry.customType === ENTRY)) pi.appendEntry(ENTRY, { kind: "on", scope });
			const content = await watch.beside(event.prompt, shipping(ctx));
			return content === undefined ? undefined : { message: { customType: "recheck", content, display: false } };
		}),
	);

	pi.on("message_end", (event, ctx) =>
		inOrder(ctx, async () => {
			const message = event.message;
			if (message.role === "user" && !message.synthetic && message.attribution !== "agent") await watch.hear(textOf(message.content as Content), ctx.cwd);
			else if (message.role === "assistant") {
				reply = { text: textOf(message.content as Content), stopReason: message.stopReason };
				if (message.stopReason === "aborted") watch.interrupt();
			} else if (message.role === "custom" && message.customType === "async-result") {
				const jobs = (message.details as { jobs?: Job[] } | undefined)?.jobs ?? [];
				const text = jobs.length === 1 ? textOf(message.content as Content) : "";
				for (const job of jobs) if (job.jobId) await watch.finish(job.jobId, jobs.length === 1 ? jobOutcome(job, text) : { exit: job.exitCode, text });
			}
		}),
	);

	pi.on("tool_call", (event, ctx) =>
		inOrder(ctx, async () => {
			const reason = await watch.call(event.toolCallId, event.toolName, event.input as Record<string, unknown>, ctx.cwd);
			return reason === undefined ? undefined : { block: true, reason };
		}),
	);

	pi.on("tool_result", (event, ctx) =>
		inOrder(ctx, async () => {
			const details = event.details as { exitCode?: number; trace?: Trace; async?: { state?: string; jobId?: string }; jobs?: Job[] } | undefined;
			const text = textOf(event.content as Content);
			const notes: (string | undefined)[] = [];
			if (event.toolName === "wait") {
				const settled = (details?.jobs ?? []).filter(job => job.id && job.status !== "running");
				for (const job of settled) notes.push(await watch.finish(job.id!, settled.length === 1 ? jobOutcome(job, text) : { exit: job.exitCode, text: "" }));
			} else {
				const job = details?.async?.state === "running" ? details.async.jobId : undefined;
				notes.push(await watch.answer(event.toolCallId, { exit: details?.exitCode ?? (event.isError ? undefined : 0), trace: details?.trace, text }, job));
			}
			const note = notes.filter(Boolean).join("\n");
			return note ? { content: [...event.content, { type: "text" as const, text: note }] } : undefined;
		}),
	);

	pi.on("agent_end", (event, ctx) =>
		inOrder(ctx, async () => {
			// A relaunch goes on with the same turn; a wait for background work leaves the files to anyone.
			if (!event.willContinue || event.awaitingAsyncWork) await watch.rest(event.awaitingAsyncWork === true);
		}),
	);

	pi.on("session_stop", (_event, ctx) =>
		inOrder(ctx, async () => {
			// A failed reply is asked for no proof, but omp waits here and not at `agent_end`, so the files are read before anyone hears that the turn is over.
			if (reply.stopReason === "error" || reply.stopReason === "aborted") {
				await watch.leave();
				return undefined;
			}
			const { relaunch, gaveUp } = await watch.end(reply.text, shipping(ctx));
			if (gaveUp) {
				pi.appendEntry(ENTRY, { kind: "gave-up", reason: gaveUp });
				if (ctx.hasUI) ctx.ui.notify(`This change is not verified: ${gaveUp}.`, "warning");
			}
			return relaunch === undefined ? undefined : { continue: true, additionalContext: relaunch };
		}),
	);
}
