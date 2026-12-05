/** Settings › Machines' routes: only the desktop window reads or changes the list, a change is checked whole, and no answer holds a key. */
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guardsFor } from "./http";
import { parseChange, machineRoutes } from "./machine-routes";
import { Machines } from "./machines";
import { PhoneAccess } from "./phone-access";

const TOKEN = "main-token";
const LOCAL = "127.0.0.1:4317";
const DNS = "mac.tailnet.ts.net";
const CODE = "c".repeat(43);
const DEVICE_TOKEN = "device-token-of-studio";
const MEDIA_KEY = "media-key-of-studio";
/** The server a handler is passed, which these routes never use. */
const server = { timeout: () => {} };

/** The routes over a list that already holds one machine, and a phone paired with this computer's own Phone access. */
function setup() {
	const dir = mkdtempSync(join(tmpdir(), "machine-routes-"));
	const file = join(dir, "machines.json");
	writeFileSync(file, JSON.stringify({ machines: [{ id: "studio", name: "Studio", url: "https://studio.tailnet.ts.net", token: DEVICE_TOKEN, mediaKey: MEDIA_KEY, addedAt: "2026-12-05T00:00:00.000Z" }] }), { mode: 0o600 });
	const phones = new PhoneAccess(join(dir, "phone-access.json"));
	phones.setEnabled(true, DNS);
	const phone = phones.exchange(phones.createCode().code, "Pixel", DNS)!;
	const route = machineRoutes(guardsFor(4317, TOKEN, phones), new Machines("build-a", () => {}, file, "Laptop"))["/api/machines"]!;
	const get = (host: string, token: string, origin: string) => route.GET!(new Request(`http://${host}/api/machines`, { headers: { host, origin, authorization: `Bearer ${token}` } }), server);
	const put = (body: unknown) =>
		route.PUT!(new Request(`http://${LOCAL}/api/machines`, { method: "PUT", headers: { host: LOCAL, origin: `http://${LOCAL}`, authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body) }), server);
	return { get, put, phoneToken: phone.token };
}

test("a paired phone cannot read the list, and the desktop window reads it without any key", async () => {
	const { get, phoneToken } = setup();
	expect((await get(DNS, phoneToken, `https://${DNS}`)).status).toBe(403);
	const read = await get(LOCAL, TOKEN, `http://${LOCAL}`);
	expect(read.status).toBe(200);
	const text = await read.text();
	expect(JSON.parse(text)).toEqual([{ id: "studio", name: "Studio", url: "https://studio.tailnet.ts.net", state: { kind: "checking" }, workspaces: [] }]);
	expect(text).not.toContain(DEVICE_TOKEN);
	expect(text).not.toContain(MEDIA_KEY);
});

test("rename and remove answer the list without any key, and a bad change is a 400", async () => {
	const { put } = setup();
	const renamed = await put({ op: "rename", id: "studio", name: "  Desk  " });
	const text = await renamed.text();
	expect(JSON.parse(text).map(({ name }: { name: string }) => name)).toEqual(["Desk"]);
	expect(text).not.toContain(DEVICE_TOKEN);
	expect(text).not.toContain(MEDIA_KEY);
	expect((await put({ op: "rename", id: "studio", name: "a/b" })).status).toBe(400);
	expect((await put({ op: "rename", id: "nope", name: "X" })).status).toBe(404);
	expect((await put({ op: "add", link: "https://studio.tailnet.ts.net/", name: "" })).status).toBe(400);
	expect(await (await put({ op: "remove", id: "studio" })).json()).toEqual([]);
});

test("a change is checked whole: the link split, the name trimmed or taken from the DNS name, and one name rule", () => {
	const link = `https://studio.tailnet.ts.net/#pair=${CODE}`;
	expect(parseChange({ op: "add", link, name: " Studio Mac " })).toEqual({ op: "add", url: "https://studio.tailnet.ts.net", code: CODE, name: "Studio Mac" });
	expect(parseChange({ op: "add", link, name: "  " })).toEqual({ op: "add", url: "https://studio.tailnet.ts.net", code: CODE, name: "studio" });
	expect(parseChange({ op: "add", link: "studio.tailnet.ts.net", name: "" })).toStartWith("Paste the whole link");
	expect(parseChange({ op: "rename", id: "a", name: "x".repeat(60) })).toEqual({ op: "rename", id: "a", name: "x".repeat(60) });
	const badName = parseChange({ op: "rename", id: "a", name: "x".repeat(61) });
	expect(badName).toStartWith("A name has 1 to 60");
	expect(parseChange({ op: "rename", id: "a", name: " " })).toBe(badName);
	expect(parseChange({ op: "rename", id: "a", name: "<b>" })).toBe(badName);
	expect(parseChange({ op: "remove", id: "a" })).toEqual({ op: "remove", id: "a" });
	expect(parseChange({ op: "remove" })).toStartWith("Expected");
	expect(parseChange(null)).toStartWith("Expected");
});
