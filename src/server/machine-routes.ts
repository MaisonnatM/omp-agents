/** Settings › Machines' routes: the list without its keys, and the changes, which only this computer's own page makes; and a machine's transcript images, fetched through this server. */
import { errorText, isNonEmpty, isObject } from "../json";
import { DEVICE_NAME, DEVICE_NAME_MAX } from "../shared/access";
import { MACHINE_MEDIA_PATH, parsePairingLink } from "../shared/machines";
import { answer, fail, type Guards } from "./http";
import { MachineError, type Machines } from "./machines";
import type { Routes } from "./route-kit";

/** A change `PUT /api/machines` accepts once checked: the pairing link split into address and code, and every name valid. */
export type CheckedChange = { op: "add"; url: string; code: string; name: string } | { op: "rename"; id: string; name: string } | { op: "remove"; id: string };

const SHAPE = "Expected { op: add, link, name }, { op: rename, id, name }, or { op: remove, id }";
const BAD_LINK = "Paste the whole link that Pair a phone shows on that machine, such as https://mac.tailnet.ts.net/#pair=…";
const BAD_NAME = `A name has 1 to ${DEVICE_NAME_MAX} letters, digits, spaces, or . ' _ -`;

/** `name` trimmed, when it is one a machine may have. */
function machineName(name: string): string | null {
	const trimmed = name.trim();
	return trimmed !== "" && DEVICE_NAME.test(trimmed) ? trimmed : null;
}

/** The change `body` asks for, an empty name on add taking the first label of the machine's DNS name; or why it is refused. */
export function parseChange(body: unknown): CheckedChange | string {
	if (!isObject(body)) return SHAPE;
	if (body.op === "add" && typeof body.link === "string" && typeof body.name === "string") {
		const pairing = parsePairingLink(body.link);
		if (!pairing) return BAD_LINK;
		const name = machineName(body.name.trim() === "" ? (new URL(pairing.url).hostname.split(".")[0] ?? "") : body.name);
		return name ? { op: "add", ...pairing, name } : BAD_NAME;
	}
	if (body.op === "rename" && isNonEmpty(body.id) && typeof body.name === "string") {
		const name = machineName(body.name);
		return name ? { op: "rename", id: body.id, name } : BAD_NAME;
	}
	if (body.op === "remove" && isNonEmpty(body.id)) return { op: "remove", id: body.id };
	return SHAPE;
}

/** The routes, spread into the server's own rather than the route kit's: a paired phone's token, which the kit admits, is refused, as on Phone access's; a machine's images take the media key, as `/api/media` does. */
export function machineRoutes(guards: Guards, machines: Machines): Routes {
	return {
		[MACHINE_MEDIA_PATH]: {
			GET: async req => {
				const refused = guards.admitMedia(req);
				if (refused) return refused;
				const params = new URL(req.url).searchParams;
				return machines.media(params.get("machine") ?? "", params.get("url") ?? "").catch((err: unknown) => (err instanceof MachineError ? fail(err.status, err.message) : fail(502, errorText(err))));
			},
		},
		"/api/machines": {
			GET: async req => guards.admitMain(req, "Machines") ?? Response.json(machines.list()),
			PUT: async req => {
				const guarded = await guards.writeBodyLocal(req);
				if (guarded instanceof Response) return guarded;
				const change = parseChange(guarded.body);
				if (typeof change === "string") return fail(400, change);
				const refuse = (err: unknown): Response | null => (err instanceof MachineError ? fail(err.status, err.message) : null);
				switch (change.op) {
					case "add":
						return answer(() => machines.add(change.url, change.code, change.name), refuse);
					case "rename":
						return answer(async () => machines.rename(change.id, change.name), refuse);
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
