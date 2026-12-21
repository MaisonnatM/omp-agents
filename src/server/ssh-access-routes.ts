/**
 * Settings › SSH access's routes: the desktop window reads this computer's SSH server and changes it; a paired device,
 * such as the laptop that paired this machine, may add its own key and nothing else; and the laptop's own page asks it
 * to add its key on a paired machine.
 */
import { errorText, isBoolean, isNonEmpty, isObject, isString } from "../json";
import { MACHINE_SSH_PATH, type MachineSshAccess, SSH_ACCESS_DEVICE_KEY_PATH, SSH_ACCESS_INSTALL_PATH, SSH_ACCESS_KEYS_PATH, SSH_ACCESS_PATH, type SshAccessView } from "../shared/ssh-access";
import { MACHINE_GONE } from "../shared/machines";
import { fail, type Guards } from "./http";
import { MachineError, type Machines } from "./machines";
import type { Routes } from "./route-kit";
import { blobOf, keyLine, listKeys, parsePublicKey, type PublicKey, SshError, type SshHost } from "./ssh-access";
import type { Tailscale } from "./tailscale";

/** What the SSH access routes read. */
export interface SshAccessRoutesEnv {
	host: SshHost;
	tailscale: Tailscale;
	/** This computer's own public key, which `PUT /api/machine-ssh` adds on a paired machine. */
	ownKey: () => Promise<PublicKey>;
}

const BAD_KEY = "Paste one public key line, such as ssh-ed25519 AAAA… you@laptop";

/** The error a refusal of the host or a machine stands for, else a 500 with what went wrong. */
const refusal = (err: unknown): Response => (err instanceof SshError || err instanceof MachineError ? fail(err.status, err.message) : fail(500, errorText(err)));

/** A machine's answer to its device-key route, its fields checked; `null` when it is not one. */
function deviceKeyAnswer(json: unknown): { user: string; running: boolean; asksPermission: boolean } | null {
	if (!isObject(json)) return null;
	const { user, running, asksPermission } = json;
	return isNonEmpty(user) && isBoolean(running) && isBoolean(asksPermission) ? { user, running, asksPermission } : null;
}

export function sshAccessRoutes(guards: Guards, { host, tailscale, ownKey }: SshAccessRoutesEnv, machines: Machines): Routes {
	const view = async (): Promise<SshAccessView> => {
		const [status, text, asksPermission, tailnet] = await Promise.all([host.status(), host.readKeys(), host.asksPermission(), tailscale.status()]);
		return { ...status, user: host.user, keys: text === null ? null : listKeys(text), asksPermission, hosts: tailnet.dnsName ? [tailnet.dnsName] : [] };
	};
	/** Runs `change` for the desktop window's write, then answers the view as it is after. */
	const desktop = async (req: Request, change: (body: unknown) => Promise<Response | null>): Promise<Response> => {
		const guarded = await guards.writeBodyLocal(req);
		if (guarded instanceof Response) return guarded;
		try {
			return (await change(guarded.body)) ?? Response.json(await view());
		} catch (err) {
			return refusal(err);
		}
	};
	return {
		[SSH_ACCESS_PATH]: {
			GET: async req => guards.admitMain(req, "SSH access") ?? view().then(next => Response.json(next), refusal),
		},
		[SSH_ACCESS_INSTALL_PATH]: {
			PUT: req => desktop(req, async () => (await host.install(), null)),
		},
		[SSH_ACCESS_KEYS_PATH]: {
			PUT: req =>
				desktop(req, async body => {
					if (isObject(body) && body.op === "add" && isString(body.key)) {
						const key = parsePublicKey(body.key);
						if (!key) return fail(400, BAD_KEY);
						await host.addKey(key);
						return null;
					}
					if (!isObject(body) || body.op !== "remove" || !isString(body.fingerprint)) return fail(400, "Expected { op: add, key } or { op: remove, fingerprint }");
					const text = await host.readKeys();
					if (text === null) return fail(409, "This computer's keys cannot be read here, so none can be removed from the dashboard.");
					const blob = blobOf(text, body.fingerprint);
					if (!blob) return fail(404, "That key is not in the list.");
					await host.removeKey(blob);
					return null;
				}),
		},
		/**
		 * `{ key }`: a paired device's own public key, added so it may sign in here over SSH, which reaches no more than
		 * the commands its sessions already run. Where adding it shows the permission prompt, the answer comes at once and
		 * the key works once someone accepts it on this computer.
		 */
		[SSH_ACCESS_DEVICE_KEY_PATH]: {
			PUT: async req => {
				const guarded = await guards.writeBody(req);
				if (guarded instanceof Response) return guarded;
				const key = isObject(guarded.body) && isString(guarded.body.key) ? parsePublicKey(guarded.body.key) : null;
				if (!key) return fail(400, BAD_KEY);
				try {
					const [status, asksPermission] = await Promise.all([host.status(), host.asksPermission()]);
					const added = host.addKey(key);
					if (asksPermission) added.catch((err: unknown) => console.error(`omp-agents: a paired device's SSH key was not added: ${errorText(err)}`));
					else await added;
					return Response.json({ user: host.user, running: status.running, asksPermission });
				} catch (err) {
					return refusal(err);
				}
			},
		},
		/** `{ machine }`: adds this computer's key on the paired machine and answers the command that signs in there. */
		[MACHINE_SSH_PATH]: {
			PUT: async req => {
				const guarded = await guards.writeBodyLocal(req);
				if (guarded instanceof Response) return guarded;
				const { body } = guarded;
				if (!isObject(body) || !isNonEmpty(body.machine)) return fail(400, "Expected { machine }");
				const record = machines.list().find(entry => entry.id === body.machine);
				if (!record) return fail(404, MACHINE_GONE);
				try {
					const key = await ownKey();
					const answer = deviceKeyAnswer(await machines.api(record.id, SSH_ACCESS_DEVICE_KEY_PATH, { key: keyLine(key) }));
					if (!answer) return fail(502, `${record.name} sent an answer this dashboard cannot read`);
					const access: MachineSshAccess = { command: `ssh ${answer.user}@${new URL(record.url).hostname}`, asksPermission: answer.asksPermission, running: answer.running };
					return Response.json(access);
				} catch (err) {
					return refusal(err);
				}
			},
		},
	};
}
