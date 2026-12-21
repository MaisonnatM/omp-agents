/**
 * Settings › SSH access: public keys parsed and fingerprinted as OpenSSH does, and this computer's SSH server and
 * authorized keys behind {@link SshHost}, whose commands go through an injectable runner so tests never touch the real ones.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { run } from "../proc";
import type { SshKeyView } from "../shared/ssh-access";

/** A public key that passed {@link parsePublicKey}: `blob` is its base64 body, which names it whatever its comment. */
export interface PublicKey {
	type: string;
	blob: string;
	comment: string;
}

const KEY_TYPES: Record<string, true> = {
	"ssh-ed25519": true,
	"ssh-rsa": true,
	"ecdsa-sha2-nistp256": true,
	"ecdsa-sha2-nistp384": true,
	"ecdsa-sha2-nistp521": true,
	"sk-ssh-ed25519@openssh.com": true,
	"sk-ecdsa-sha2-nistp256@openssh.com": true,
};
const LINE = /^(\S+) ([A-Za-z0-9+/]+={0,2})(?: ([^\x00-\x1f\x7f]{0,200}))?$/;

/** The key type the blob itself names: its first field, a length-prefixed string, as the SSH wire format writes it. */
function blobType(blob: string): string | null {
	const bytes = Buffer.from(blob, "base64");
	if (bytes.length < 4 || bytes.toString("base64").replace(/=+$/, "") !== blob.replace(/=+$/, "")) return null;
	const length = bytes.readUInt32BE(0);
	return length > 0 && length <= 64 && 4 + length < bytes.length ? bytes.subarray(4, 4 + length).toString("latin1") : null;
}

/** `text` as one public key line, `<type> <base64> [comment]`, whose blob names the same type; `null` otherwise. */
export function parsePublicKey(text: string): PublicKey | null {
	const match = LINE.exec(text.trim().replace(/[ \t]+/g, " "));
	if (!match) return null;
	const [, type = "", blob = "", comment = ""] = match;
	return Object.hasOwn(KEY_TYPES, type) && blobType(blob) === type ? { type, blob, comment: comment.trim() } : null;
}

/** `key` as its one `authorized_keys` line, without the newline. */
export const keyLine = (key: PublicKey): string => `${key.type} ${key.blob}${key.comment ? ` ${key.comment}` : ""}`;

/** `SHA256:` and the unpadded base64 of the blob's sha256, as `ssh-keygen -lf` prints it. */
export const fingerprint = (blob: string): string => `SHA256:${createHash("sha256").update(Buffer.from(blob, "base64")).digest("base64").replace(/=+$/, "")}`;

/** The key on one `authorized_keys` line, which may start with options; `null` for a blank, a comment, or a line it cannot read. */
function lineKey(line: string): PublicKey | null {
	const words = line.trim().split(/\s+/);
	const at = words.findIndex(word => Object.hasOwn(KEY_TYPES, word));
	return at < 0 ? null : parsePublicKey(words.slice(at).join(" "));
}

/** Every key in an `authorized_keys` file's `text`, once each by blob, in file order. */
export function listKeys(text: string): SshKeyView[] {
	const seen = new Set<string>();
	const keys: SshKeyView[] = [];
	for (const key of text.split(/\r?\n/).map(lineKey)) {
		if (!key || seen.has(key.blob)) continue;
		seen.add(key.blob);
		keys.push({ fingerprint: fingerprint(key.blob), type: key.type, comment: key.comment });
	}
	return keys;
}

/** The blob of the key in `text` whose fingerprint is `wanted`, else `null`. */
export const blobOf = (text: string, wanted: string): string | null =>
	text
		.split(/\r?\n/)
		.map(lineKey)
		.find(key => key && fingerprint(key.blob) === wanted)?.blob ?? null;

/** `text` with `key` on a line of its own at the end, or unchanged when a line already holds its blob. */
export function withKey(text: string, key: PublicKey): string {
	if (text.split(/\r?\n/).some(line => lineKey(line)?.blob === key.blob)) return text;
	const line = `${keyLine(key)}\n`;
	return text === "" || text.endsWith("\n") ? text + line : `${text}\n${line}`;
}

/** `text` without the lines whose key has `blob`. */
export const withoutKey = (text: string, blob: string): string =>
	text
		.split(/(?<=\n)/)
		.filter(line => lineKey(line)?.blob !== blob)
		.join("");

/** One command's run: what it printed and its exit code, or `null` when it could not start. */
export type SshRun = (argv: string[], timeoutMs: number) => Promise<{ stdout: string; code: number } | null>;

const realRun: SshRun = async (argv, timeoutMs) => {
	try {
		const result = await run(argv, { timeoutMs });
		return { stdout: result.stdout, code: result.code };
	} catch {
		return null;
	}
};

/** A change the SSH server or its keys refused, with the HTTP status its route answers. */
export class SshError extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
	}
}

/** What the server reads of this computer's SSH server and changes in it. */
export interface SshHost {
	user: string;
	status(): Promise<{ supported: boolean; installed: boolean; running: boolean; isAdmin: boolean }>;
	/** Turns the SSH server on, installing it first where the system needs that; the system asks for permission. */
	install(): Promise<void>;
	/** The authorized keys file's text, `""` while there is none, or `null` when this process may not read it. */
	readKeys(): Promise<string | null>;
	/** Whether {@link addKey} and {@link removeKey} show the system's permission prompt. */
	asksPermission(): Promise<boolean>;
	/** Adds `key` unless its blob is already there. */
	addKey(key: PublicKey): Promise<void>;
	removeKey(blob: string): Promise<void>;
}

const QUICK_MS = 15_000;
/** How long a run that waits on the permission prompt, or on Windows installing OpenSSH, may take. */
const PROMPT_MS = 10 * 60_000;
const ADMINISTRATORS_SID = "S-1-5-32-544";
const ADMIN_KEYS = "Join-Path $env:ProgramData 'ssh\\administrators_authorized_keys'";

/** `text` as a PowerShell single-quoted string. */
const quoted = (text: string): string => `'${text.replace(/'/g, "''")}'`;

/**
 * The argv that runs `script` in an elevated PowerShell, which shows the UAC prompt on this computer and waits for it;
 * the script travels base64-encoded, so no quoting reaches the elevated shell, and its exit code comes back.
 */
export function elevatedPowerShell(script: string): string[] {
	const encoded = Buffer.from(`$ErrorActionPreference = 'Stop'\n${script}`, "utf16le").toString("base64");
	return ["powershell", "-NoProfile", "-NonInteractive", "-Command", `$p = Start-Process powershell -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${encoded}'; exit $p.ExitCode`];
}

/** The script that rewrites the administrators' keys file through `$lines` and gives it the ACL sshd requires: Administrators and SYSTEM only, by SID, since group names differ by language. */
const adminKeysScript = (change: string): string =>
	[
		`$f = ${ADMIN_KEYS}`,
		"New-Item -ItemType Directory -Force -Path (Split-Path $f) | Out-Null",
		"$lines = @(); if (Test-Path $f) { $lines = @(Get-Content -Path $f) }",
		change,
		"[IO.File]::WriteAllLines($f, [string[]]$lines)",
		`icacls $f /inheritance:r /grant '*${ADMINISTRATORS_SID}:F' /grant '*S-1-5-18:F' | Out-Null`,
		"if ($LASTEXITCODE -ne 0) { exit 1 }",
	].join("\n");

/** The blob on a PowerShell line `$_`, matched as {@link lineKey} would for a plain line. */
const blobTest = (blob: string): string => `(($_ -split '\\s+') -contains ${quoted(blob)})`;

const WINDOWS_INSTALL = [
	"if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) { Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0 | Out-Null }",
	"Set-Service -Name sshd -StartupType Automatic",
	"Start-Service sshd",
	"if (-not (Get-NetFirewallRule -Name OpenSSH-Server-In-TCP -ErrorAction SilentlyContinue)) { New-NetFirewallRule -Name OpenSSH-Server-In-TCP -DisplayName 'OpenSSH Server (sshd)' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22 | Out-Null }",
].join("\n");

const DECLINED = "The change did not happen: the permission prompt was declined, or the system refused it.";

/**
 * A {@link SshHost} for `platform`, running commands through `runCommand` and keeping a user's own keys under `home`:
 * Windows through its OpenSSH Server and an administrator's keys file, written by an elevated PowerShell; macOS
 * through Remote Login; any other system only manages `~/.ssh/authorized_keys`.
 */
export function sshHostOver({ platform = process.platform, runCommand = realRun, home = homedir(), user = userInfo().username }: { platform?: NodeJS.Platform; runCommand?: SshRun; home?: string; user?: string } = {}): SshHost {
	const userKeys = join(home, ".ssh", "authorized_keys");
	let admin: Promise<boolean> | null = null;
	// An administrator's token lists the Administrators SID even before elevation, marked for deny only.
	const isAdmin = (): Promise<boolean> => (admin ??= platform === "win32" ? runCommand(["whoami", "/groups"], QUICK_MS).then(result => result?.code === 0 && result.stdout.includes(ADMINISTRATORS_SID)) : Promise.resolve(false));
	const elevatedKeys = async (): Promise<boolean> => platform === "win32" && (await isAdmin());
	const elevate = async (script: string): Promise<void> => {
		const result = await runCommand(elevatedPowerShell(script), PROMPT_MS);
		if (!result || result.code !== 0) throw new SshError(409, DECLINED);
	};
	const readUserKeys = (): string => (existsSync(userKeys) ? readFileSync(userKeys, "utf8") : "");
	const writeUserKeys = (text: string): void => {
		mkdirSync(dirname(userKeys), { recursive: true, mode: 0o700 });
		writeFileSync(userKeys, text, { mode: 0o600 });
		if (platform !== "win32") {
			chmodSync(dirname(userKeys), 0o700);
			chmodSync(userKeys, 0o600);
		}
	};
	return {
		user,
		async status() {
			if (platform === "win32") {
				const [service, administrator] = await Promise.all([runCommand(["powershell", "-NoProfile", "-NonInteractive", "-Command", "(Get-Service sshd -ErrorAction SilentlyContinue).Status"], QUICK_MS), isAdmin()]);
				const state = service?.code === 0 ? service.stdout.trim() : "";
				return { supported: true, installed: state !== "", running: state === "Running", isAdmin: administrator };
			}
			if (platform === "darwin") {
				const sshd = await runCommand(["launchctl", "print", "system/com.openssh.sshd"], QUICK_MS);
				return { supported: true, installed: true, running: sshd?.code === 0, isAdmin: false };
			}
			return { supported: false, installed: false, running: false, isAdmin: false };
		},
		async install() {
			if (platform === "win32") return elevate(WINDOWS_INSTALL);
			if (platform === "darwin") {
				const result = await runCommand(["osascript", "-e", 'do shell script "systemsetup -setremotelogin on" with administrator privileges'], PROMPT_MS);
				if (!result || result.code !== 0) throw new SshError(409, DECLINED);
				return;
			}
			throw new SshError(409, "The dashboard can turn on SSH only on Windows and macOS.");
		},
		async readKeys() {
			return (await elevatedKeys()) ? null : readUserKeys();
		},
		asksPermission: elevatedKeys,
		async addKey(key) {
			if (!(await elevatedKeys())) return writeUserKeys(withKey(readUserKeys(), key));
			// The line travels base64-encoded, so no character of its comment reaches the script as code.
			return elevate(adminKeysScript(`if (-not ($lines | Where-Object { ${blobTest(key.blob)} })) { $lines += [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(${quoted(Buffer.from(keyLine(key)).toString("base64"))})) }`));
		},
		async removeKey(blob) {
			if (!(await elevatedKeys())) return writeUserKeys(withoutKey(readUserKeys(), blob));
			return elevate(adminKeysScript(`$lines = @($lines | Where-Object { -not ${blobTest(blob)} })`));
		},
	};
}

/**
 * This computer's own public key, `~/.ssh/id_ed25519.pub`, made first with `ssh-keygen` and no passphrase when there
 * is none, for a paired machine to let it sign in.
 */
export async function ownPublicKey(home = homedir(), runCommand: SshRun = realRun): Promise<PublicKey> {
	const file = join(home, ".ssh", "id_ed25519");
	if (!existsSync(`${file}.pub`)) {
		mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
		const made = await runCommand(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", file], QUICK_MS);
		if (!made || made.code !== 0) throw new SshError(500, made ? "ssh-keygen could not make this computer's key." : "ssh-keygen is not installed on this computer.");
	}
	const key = parsePublicKey(readFileSync(`${file}.pub`, "utf8"));
	if (!key) throw new SshError(500, `${file}.pub does not hold a public key.`);
	return key;
}
