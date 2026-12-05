/** Settings › Machines' routes: the list without its keys, and the changes, which only this computer's own page makes. */
import { isNonEmpty, isObject } from "../json";
import { MACHINE_NAME_MAX, type MachineChange, parsePairingLink } from "../shared/machines";
import { answer, fail, type Guards } from "./http";
import { MachineError, type Machines } from "./machines";
import type { Routes } from "./route-kit";

/** `name` trimmed, when it is one a machine may have. */
const machineName = (name: unknown): string | null => (isNonEmpty(name) && name.trim().length <= MACHINE_NAME_MAX ? name.trim() : null);

function parseChange(body: unknown): MachineChange | null {
	if (!isObject(body)) return null;
	if (body.op === "add" && typeof body.link === "string" && typeof body.name === "string") return { op: "add", link: body.link, name: body.name };
	if (body.op === "rename" && isNonEmpty(body.id) && typeof body.name === "string") return { op: "rename", id: body.id, name: body.name };
	if (body.op === "remove" && isNonEmpty(body.id)) return { op: "remove", id: body.id };
	return null;
}

/** The routes, spread into the server's own rather than the route kit's: a paired phone's token, which the kit admits, is refused, as on Phone access's. */
export function machineRoutes(guards: Guards, machines: Machines): Routes {
	return {
		"/api/machines": {
			GET: async req => {
				const refused = guards.admit(req);
				if (refused) return refused;
				if (guards.signer(req)?.kind !== "main") return fail(403, "Only this computer's own page can read Machines.");
				return Response.json(machines.list());
			},
			PUT: async req => {
				const guarded = await guards.writeBodyLocal(req);
				if (guarded instanceof Response) return guarded;
				const change = parseChange(guarded.body);
				if (!change) return fail(400, "Expected { op: add, link, name }, { op: rename, id, name }, or { op: remove, id }");
				const refuse = (err: unknown): Response | null => (err instanceof MachineError ? fail(err.status, err.message) : null);
				switch (change.op) {
					case "add": {
						const pairing = parsePairingLink(change.link);
						if (!pairing) return fail(400, "Paste the whole link that Pair a phone shows on that machine, such as https://mac.tailnet.ts.net/#pair=…");
						const name = change.name.trim() === "" ? new URL(pairing.url).hostname.split(".")[0]! : machineName(change.name);
						if (!name) return fail(400, `A machine's name has 1 to ${MACHINE_NAME_MAX} characters.`);
						return answer(() => machines.add(pairing.url, pairing.code, name), refuse);
					}
					case "rename": {
						const name = machineName(change.name);
						if (!name) return fail(400, `A machine's name has 1 to ${MACHINE_NAME_MAX} characters.`);
						return answer(async () => machines.rename(change.id, name), refuse);
					}
					case "remove":
						return answer(async () => machines.remove(change.id), refuse);
					default: {
						const never: never = change;
						return never;
					}
				}
			},
		},
	};
}
