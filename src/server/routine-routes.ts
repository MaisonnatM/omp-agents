/** A routine's webhook, the one route a program on this computer calls with the routine's token in place of the dashboard's, and a run's report, which the Routines page reads. */
import { errorText } from "../json";
import { hookTokenOf, runOutput, runsHere, type Routine, type RunReportWire, type TriggerEvent } from "../routines";
import { tokenMatches } from "./auth";
import { fail, type Guards } from "./http";
import type { Routes } from "./route-kit";
import { webhookEvent } from "./routine-triggers";

/** The largest body a webhook request may carry; a run keeps only the first `MAX_TRIGGER_DETAIL` characters of it. */
export const MAX_HOOK_BODY = 64 * 1024;

/** What a webhook reads and starts, and the runs' reports. */
export interface RoutineRoutesEnv {
	/** Routine `id`'s webhook token, or `null` when no routine has that id or it has no webhook trigger. */
	hookToken(id: string): string | null;
	/** Starts a run of routine `id` for `event`, or says why it cannot, such as the routine being off. */
	hook(id: string, event: TriggerEvent): string | null;
	/** What routine `id`'s run at `at` left: its command's output and its session's last reply, each `null` when it has none; `null` when no such run exists. */
	report(id: string, at: number): RunReportWire | null;
}

/**
 * The webhook's reads over `routines`, the routines file's: a run starts through `runner` when the routine runs on this
 * computer and `owns()`, this server holding the owner lock that runs routines; `reply` reads a session's last reply.
 */
export function routineHooks(
	routines: { readonly value: readonly Routine[] },
	owns: () => boolean,
	runner: { hook(id: string, event: TriggerEvent): Promise<void> },
	reply: (sessionId: string) => string | null,
): RoutineRoutesEnv {
	const find = (id: string): Routine | undefined => routines.value.find(routine => routine.id === id);
	return {
		hookToken: id => {
			const routine = find(id);
			return routine ? hookTokenOf(routine) : null;
		},
		hook: (id, event) => {
			const routine = find(id);
			if (!routine || !runsHere(routine)) return "This routine is off, or runs on another computer.";
			if (!owns()) return "Another dashboard on this computer runs routines: call the webhook at its address.";
			void runner.hook(id, event).catch((err: unknown) => console.error(`omp-agents: a webhook's routine failed to start: ${errorText(err)}`));
			return null;
		},
		report: (id, at) => {
			const run = find(id)?.runs.find(each => each.at === at);
			if (!run) return null;
			const sessionId = run.outcome.kind === "started" || run.outcome.kind === "command" ? run.outcome.sessionId : undefined;
			return { output: runOutput(routines.value, id, at), reply: sessionId === undefined ? null : reply(sessionId) };
		},
	};
}

const NO_HOOK = "No such webhook";

/**
 * `POST /api/routines/<id>/hook/<token>`, from a program on this computer: the body, JSON or text, starts a run of
 * routine `<id>` that carries it, with 202; 404 when the routine has no webhook of that token, compared in constant time,
 * 413 for a body over {@link MAX_HOOK_BODY}, and 409 when the routine is off or this server does not run routines.
 * It needs no dashboard token, only the webhook's, and answers only at the loopback address.
 */
export function routineRoutes(guards: Guards, env: RoutineRoutesEnv): Routes {
	return {
		"/api/routines/:id/hook/:token": {
			POST: async req => {
				if (!guards.loopback(req)) return fail(403, "forbidden host");
				const [id, token] = hookParams(new URL(req.url).pathname);
				const expected = id === undefined ? null : env.hookToken(id);
				if (id === undefined || expected === null || !tokenMatches(expected, token)) return fail(404, NO_HOOK);
				if (Number(req.headers.get("content-length") ?? 0) > MAX_HOOK_BODY) return tooLarge();
				const body = await req.arrayBuffer();
				if (body.byteLength > MAX_HOOK_BODY) return tooLarge();
				const refused = env.hook(id, webhookEvent(new TextDecoder().decode(body)));
				return refused === null ? Response.json({ started: true }, { status: 202 }) : fail(409, refused);
			},
		},
		// `routineOutputPath`: the output and the closing reply the routines message leaves out, for the run the Routines page shows.
		"/api/routines/output": {
			GET: async req => {
				const refused = guards.admit(req);
				if (refused) return refused;
				const params = new URL(req.url).searchParams;
				const report = env.report(params.get("id") ?? "", Number(params.get("at")));
				return report === null ? fail(404, "No such run") : Response.json(report);
			},
		},
	};
}

const tooLarge = (): Response => fail(413, `The body is over ${MAX_HOOK_BODY / 1024} KiB`);

/** The routine id and token of a webhook path, `/api/routines/<id>/hook/<token>`. */
function hookParams(pathname: string): [id: string | undefined, token: string | undefined] {
	const [, , , id, , token] = pathname.split("/");
	try {
		return [id === undefined ? undefined : decodeURIComponent(id), token];
	} catch {
		return [undefined, undefined];
	}
}
