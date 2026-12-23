import { afterEach, expect, spyOn, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { SessionPlayground } from "../../src/shared/processes";
import { playgroundStore } from "../reads";
import { PlaygroundLink } from "./session-links";

const url = "http://localhost:4321/playground";
let restore = (): void => {};
afterEach(() => restore());

function markup(data: SessionPlayground | null, listed: string | null = null): string {
	const spy = spyOn(playgroundStore, "usePolling").mockReturnValue({ read: { data, at: 0 }, error: null, refreshing: false });
	restore = () => spy.mockRestore();
	return renderToStaticMarkup(<PlaygroundLink sessionId="s" listed={listed} />);
}

test("a playground the session serves links without a page listed for review", () => {
	expect(markup({ url, running: true, restartable: true })).toContain(`href="${url}"`);
	expect(markup(null)).toBe("");
});

test("a stopped playground is a button that starts it, or stays a link when its command is unknown", () => {
	const stopped = markup({ url, running: false, restartable: true });
	expect(stopped).toContain("header.playground-start");
	expect(stopped).not.toContain("href=");
	expect(markup({ url, running: false, restartable: false }, url)).toContain(`href="${url}"`);
});
