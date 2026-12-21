/** Settings › SSH access: what the page reads of this computer's SSH server and the keys that may sign in to it. */

/** One key allowed to sign in, as `ssh-keygen -l` names it: never its blob. */
export interface SshKeyView {
	/** `SHA256:<base64 without padding>`, as `ssh-keygen -lf` prints it. */
	fingerprint: string;
	type: string;
	comment: string;
}

/** What `GET /api/ssh-access` answers, and each change to it. */
export interface SshAccessView {
	/** Whether the dashboard can turn on an SSH server on this computer's system: Windows and macOS. */
	supported: boolean;
	installed: boolean;
	running: boolean;
	/** The account an SSH login signs in as. */
	user: string;
	/** Whether that account is an administrator, which on Windows keeps its keys in a file only an elevated program may read or write. */
	isAdmin: boolean;
	/** The allowed keys; `null` when this server cannot read them, as on Windows for an administrator. */
	keys: SshKeyView[] | null;
	/** Whether adding or removing a key shows the system's permission prompt on this computer. */
	asksPermission: boolean;
	/** The names another computer reaches this one by: its tailnet DNS name while Tailscale runs. */
	hosts: string[];
}

/** What a paired machine answers when this computer's key is added there, and what the page gets from it. */
export interface MachineSshAccess {
	/** `ssh <user>@<host>`, ready to paste in a terminal. */
	command: string;
	/** Whether the machine shows its permission prompt, which someone must accept on it before the key works. */
	asksPermission: boolean;
	/** Whether the machine's SSH server runs now. */
	running: boolean;
}

export const SSH_ACCESS_PATH = "/api/ssh-access";
export const SSH_ACCESS_INSTALL_PATH = "/api/ssh-access/install";
export const SSH_ACCESS_KEYS_PATH = "/api/ssh-access/keys";
/** The one SSH route a paired device may call: it adds its own key. */
export const SSH_ACCESS_DEVICE_KEY_PATH = "/api/ssh-access/device-key";
/** The laptop's route that adds its key on a paired machine. */
export const MACHINE_SSH_PATH = "/api/machine-ssh";

/** A change `PUT /api/ssh-access/keys` takes. */
export type SshKeyChange = { op: "add"; key: string } | { op: "remove"; fingerprint: string };
