import { describe, expect, test } from "bun:test";
import { parseSlackMessage, slackHtml, slackText } from "./slack-message";

describe("slack message", () => {
	const source = "Hello team, *quick actions* are in :)\n• point at a row\n- see [the pr](https://github.com/o/r/pull/1)\n\nthe commit: https://github.com/o/r/commit/abc.";

	test("pastes as real lists and links in HTML", () => {
		expect(slackHtml(parseSlackMessage(source))).toBe(
			'<p>Hello team, <b>quick actions</b> are in :)</p><ul><li>point at a row</li><li>see <a href="https://github.com/o/r/pull/1">the pr</a></li></ul><p>the commit: <a href="https://github.com/o/r/commit/abc">https://github.com/o/r/commit/abc</a>.</p>',
		);
	});

	test("plain text keeps bullets and each address", () => {
		expect(slackText(parseSlackMessage(source))).toBe(
			"Hello team, *quick actions* are in :)\n\n• point at a row\n• see the pr (https://github.com/o/r/pull/1)\n\nthe commit: https://github.com/o/r/commit/abc.",
		);
	});

	test("numbered lines and Slack links, with HTML escaped", () => {
		expect(slackHtml(parseSlackMessage("1. <https://x.dev|x> & y\n2) `a<b`"))).toBe('<ol><li><a href="https://x.dev">x</a> &amp; y</li><li><code>a&lt;b</code></li></ol>');
	});
});
