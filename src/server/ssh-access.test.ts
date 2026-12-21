/** Settings › SSH access's keys and system: lines parsed strictly, fingerprints as ssh-keygen prints them, one line per key, and Windows' administrator keys written only through an elevated script that grants by SID. */
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprint, listKeys, parsePublicKey, SshError, sshHostOver, type SshRun, withKey, withoutKey } from "./ssh-access";

// Made with ssh-keygen, whose `-lf` printed the fingerprints below.
const ED25519 = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFESgCs0hoxLbyBIK2DA2knDp1KsIhoLaITAMaODOCpy me@laptop";
const ED25519_FP = "SHA256:hf+fJCIpAfokEZqkzclhRrsfvF7zmk2hVLvZvccba4o";
const ECDSA = "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBFKDEHLpnbmFY1b6tOwocrKYjHzs4oVVH5cwlGTFxd6EQjXYdV9uwUAeGGf7LVEsGgdI8brkATHug3VUwuH/MaQ=";
const ECDSA_FP = "SHA256:eV/cdjEHfNwNlKc9dAdUUR2T9d70dTavCrnTrQJbgLE";
const ED25519_BLOB = ED25519.split(" ")[1]!;

test("a public key is one line of a known type whose blob names that type, with an optional comment", () => {
	expect(parsePublicKey(`  ${ED25519}\n`)).toEqual({ type: "ssh-ed25519", blob: ED25519_BLOB, comment: "me@laptop" });
	expect(parsePublicKey(ECDSA)).toEqual({ type: "ecdsa-sha2-nistp256", blob: ECDSA.split(" ")[1]!, comment: "" });
	expect(parsePublicKey(`${ED25519}\n${ECDSA}`)).toBeNull();
	expect(parsePublicKey(`ssh-rsa ${ED25519_BLOB}`)).toBeNull();
	expect(parsePublicKey(`ssh-dss ${ED25519_BLOB}`)).toBeNull();
	expect(parsePublicKey("ssh-ed25519 not-base64!")).toBeNull();
	expect(parsePublicKey("-----BEGIN OPENSSH PRIVATE KEY-----")).toBeNull();
	expect(parsePublicKey(`${ED25519}\u0007`)).toBeNull();
});

test("a fingerprint is the one ssh-keygen prints", () => {
	expect(fingerprint(ED25519_BLOB)).toBe(ED25519_FP);
	expect(fingerprint(ECDSA.split(" ")[1]!)).toBe(ECDSA_FP);
});

test("the keys file lists each key once by blob, options and comments aside, and adding or removing keeps the other lines", () => {
	const file = `# mine\n${ED25519}\nno-pty ssh-ed25519 ${ED25519_BLOB} other comment\n${ECDSA}\n`;
	expect(listKeys(file)).toEqual([
		{ fingerprint: ED25519_FP, type: "ssh-ed25519", comment: "me@laptop" },
		{ fingerprint: ECDSA_FP, type: "ecdsa-sha2-nistp256", comment: "" },
	]);
	const key = parsePublicKey(`ssh-ed25519 ${ED25519_BLOB} renamed`)!;
	expect(withKey(file, key)).toBe(file);
	expect(withKey("# mine", key)).toBe(`# mine\nssh-ed25519 ${ED25519_BLOB} renamed\n`);
	expect(withoutKey(file, ED25519_BLOB)).toBe(`# mine\n${ECDSA}\n`);
});

/** A runner that records each command and answers `whoami` as an administrator's when `admin`, and every elevated run with `elevatedCode`. */
function fakeWindows(admin: boolean, elevatedCode = 0) {
	const runs: string[][] = [];
	const runCommand: SshRun = async argv => {
		runs.push(argv);
		if (argv[0] === "whoami") return { stdout: admin ? "BUILTIN\\Administrators Alias S-1-5-32-544 Group used for deny only" : "BUILTIN\\Users Alias S-1-5-32-545", code: 0 };
		if (argv.join(" ").includes("Get-Service sshd")) return { stdout: "Running\r\n", code: 0 };
		return { stdout: "", code: argv.join(" ").includes("-Verb RunAs") ? elevatedCode : 0 };
	};
	return { runs, runCommand };
}

/** The script an elevated run carries, decoded from its `-EncodedCommand`. */
function elevatedScript(argv: string[]): string {
	const encoded = /'-EncodedCommand','([^']+)'/.exec(argv.at(-1) ?? "")?.[1] ?? "";
	return Buffer.from(encoded, "base64").toString("utf16le");
}

test("on Windows an administrator's keys are unreadable here and change only through an elevated script that grants Administrators and SYSTEM by SID", async () => {
	const { runs, runCommand } = fakeWindows(true);
	const host = sshHostOver({ platform: "win32", runCommand, home: mkdtempSync(join(tmpdir(), "ssh-home-")), user: "maxence" });
	expect(await host.status()).toEqual({ supported: true, installed: true, running: true, isAdmin: true });
	expect(await host.readKeys()).toBeNull();
	expect(await host.asksPermission()).toBe(true);
	await host.addKey(parsePublicKey(`${ED25519} it's "quoted"`)!);
	const script = elevatedScript(runs.at(-1)!);
	expect(runs.at(-1)!.join(" ")).toContain("Start-Process powershell -Verb RunAs -Wait");
	expect(script).toContain("administrators_authorized_keys");
	expect(script).toContain("/inheritance:r /grant '*S-1-5-32-544:F' /grant '*S-1-5-18:F'");
	expect(script).not.toContain("quoted");
	await host.removeKey(ED25519_BLOB);
	expect(elevatedScript(runs.at(-1)!)).toContain("'*S-1-5-32-544:F'");
});

test("a declined permission prompt is a refusal, not a success", async () => {
	const host = sshHostOver({ platform: "win32", runCommand: fakeWindows(true, 1).runCommand, home: mkdtempSync(join(tmpdir(), "ssh-home-")), user: "maxence" });
	await expect(host.install()).rejects.toBeInstanceOf(SshError);
	await expect(host.addKey(parsePublicKey(ED25519)!)).rejects.toBeInstanceOf(SshError);
});

test("a user who is not an administrator keeps keys in ~/.ssh/authorized_keys, written without any prompt", async () => {
	const home = mkdtempSync(join(tmpdir(), "ssh-home-"));
	const { runs, runCommand } = fakeWindows(false);
	const host = sshHostOver({ platform: "win32", runCommand, home, user: "guest" });
	expect(await host.asksPermission()).toBe(false);
	await host.addKey(parsePublicKey(ED25519)!);
	await host.addKey(parsePublicKey(ED25519)!);
	await host.addKey(parsePublicKey(ECDSA)!);
	expect(readFileSync(join(home, ".ssh", "authorized_keys"), "utf8")).toBe(`${ED25519}\n${ECDSA}\n`);
	await host.removeKey(ED25519_BLOB);
	expect(listKeys((await host.readKeys())!)).toEqual([{ fingerprint: ECDSA_FP, type: "ecdsa-sha2-nistp256", comment: "" }]);
	expect(runs.some(argv => argv.join(" ").includes("RunAs"))).toBe(false);
});

test("Linux only manages the keys: no SSH server to turn on", async () => {
	const host = sshHostOver({ platform: "linux", runCommand: async () => null, home: mkdtempSync(join(tmpdir(), "ssh-home-")), user: "me" });
	expect(await host.status()).toEqual({ supported: false, installed: false, running: false, isAdmin: false });
	await expect(host.install()).rejects.toBeInstanceOf(SshError);
	expect(await host.readKeys()).toBe("");
});

