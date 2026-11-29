import { describe, expect, test } from "bun:test";
import { originOf } from "../src/server/address";
import { isDashboardPage, isDashboardSender } from "./dashboard-sender";

const PORT = 47_318;
const PAGE = `${originOf(PORT)}/`;

describe("isDashboardPage", () => {
	test("takes the app page under each name the server answers to, with any query or hash", () => {
		for (const url of [PAGE, `${PAGE}#session/abc`, `${PAGE}?x=1#board`, `http://localhost:${PORT}/#inbox`]) expect(isDashboardPage(url, PORT)).toBe(true);
	});

	test("refuses the server's other pages, other ports and hosts, and other schemes", () => {
		for (const url of [
			`${originOf(PORT)}/api/artifacts/a.html`,
			`${originOf(PORT)}/api/files/raw?path=/tmp/x.html`,
			`${originOf(PORT)}/index.html`,
			`${originOf(PORT + 1)}/`,
			`http://example.com:${PORT}/`,
			`https://localhost:${PORT}/`,
			"data:text/html,<h1>hi</h1>",
			"",
		]) expect(isDashboardPage(url, PORT)).toBe(false);
	});
});

describe("isDashboardSender", () => {
	test("takes the app page in the window's main frame", () => {
		expect(isDashboardSender({ fromWindow: true, mainFrame: true, url: `${PAGE}#x` }, PORT)).toBe(true);
	});

	test("refuses a subframe, another contents, or another page on the dashboard's host", () => {
		expect(isDashboardSender({ fromWindow: true, mainFrame: false, url: PAGE }, PORT)).toBe(false);
		expect(isDashboardSender({ fromWindow: false, mainFrame: true, url: PAGE }, PORT)).toBe(false);
		expect(isDashboardSender({ fromWindow: true, mainFrame: true, url: `${originOf(PORT)}/api/artifacts/a.html` }, PORT)).toBe(false);
	});
});
