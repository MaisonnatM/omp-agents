/** `POST /api/program-status`, where a program outside the dashboard's terminals, such as a script in another terminal or CI on this computer, reports its status. */
import { parseProgramStatus, programUpdateFromJson, type ProgramUpdate } from "../shared/program-status";
import { bearerToken, tokenMatches } from "./auth";
import { fail, type Guards } from "./http";
import type { Routes } from "./route-kit";

/** The largest body a report may carry: its message keeps at most 2,048 bytes. */
export const MAX_PROGRAM_STATUS_BODY = 8 * 1024;

/** The token a report carries, and what takes it. */
export interface ProgramStatusRoutesEnv {
	token: string;
	report(update: ProgramUpdate): void;
}

const BAD_BODY = "Expected OSC 7501 pairs with an id, such as state=working:id=deploy:msg=<base64>, or JSON { id, state, kind?, msg?, progress?, app? }";

/** The update in `body`: JSON when it starts with `{`, else a report's `key=value` pairs; `null` when it holds none with an id. */
function updateOf(body: string): ProgramUpdate | null {
	const text = body.trim();
	if (text.startsWith("{")) {
		try {
			return programUpdateFromJson(JSON.parse(text));
		} catch {
			return null;
		}
	}
	const report = parseProgramStatus(text);
	return report.t === "child" ? report.update : null;
}

/**
 * `POST /api/program-status` with `Authorization: Bearer <program status token>`: keeps the status the body reports
 * under its id, or removes the record on `state=clear`, with 204; 404 for a wrong token, compared in constant time, 400
 * for a body without a valid report, and 413 for one over {@link MAX_PROGRAM_STATUS_BODY}. It needs no dashboard token,
 * only the program status one, and answers only at the loopback address.
 */
export function programStatusRoutes(guards: Guards, env: ProgramStatusRoutesEnv): Routes {
	return {
		"/api/program-status": {
			POST: async req => {
				if (!guards.loopback(req)) return fail(403, "forbidden host");
				if (!tokenMatches(env.token, bearerToken(req.headers.get("authorization")))) return fail(404, "Not found");
				if (Number(req.headers.get("content-length") ?? 0) > MAX_PROGRAM_STATUS_BODY) return tooLarge();
				const body = await req.arrayBuffer();
				if (body.byteLength > MAX_PROGRAM_STATUS_BODY) return tooLarge();
				const update = updateOf(new TextDecoder().decode(body));
				if (update === null) return fail(400, BAD_BODY);
				env.report(update);
				return new Response(null, { status: 204 });
			},
		},
	};
}

const tooLarge = (): Response => fail(413, `The body is over ${MAX_PROGRAM_STATUS_BODY / 1024} KiB`);
