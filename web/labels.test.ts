import { describe, expect, test } from "bun:test";
import { age, commandLabel, countdownWords, dayLabel, durationWords, hostLabel, listTime, modelLabel, modelOrg, providerLabel, providerOrg, sameDir, skillLabel } from "./labels";

test("a session's name leaves out the skill it opened with and its attached files, unless nothing else is left", () => {
	const named = (sessionName: string) => hostLabel({ sessionName, cwdDisplay: "~/code/website" });
	expect(named("/skill:poteto-mode fix the login")).toBe("fix the login");
	expect(named("/skill:poteto-mode")).toBe("/skill:poteto-mode");
	expect(named('make a resume about <file name="/tmp/a.png"></file> please')).toBe("make a resume about please");
	expect(named('voici le csv <file name="/tmp/a')).toBe("voici le csv");
	expect(named('make a resume about <file name="/tmp/a.html"> <article role="a')).toBe("make a resume about");
	expect(named('<file name="/tmp/a.png">')).toBe('<file name="/tmp/a.png">');
});

describe("model labels", () => {
	test("a direct provider's model reads as its family and dotted version", () => {
		expect(modelLabel("anthropic/claude-opus-5-5")).toBe("Opus 5.5");
		expect(modelOrg("anthropic/claude-opus-5-5")).toBe("anthropic");
		expect(modelLabel("openai-codex/gpt-5.5")).toBe("GPT-5.5");
		expect(modelOrg("openai-codex/gpt-5.5")).toBe("openai");
	});

	test("dated and version-first Anthropic ids read like the current ones", () => {
		expect(modelLabel("anthropic/claude-haiku-4-5-20251001")).toBe("Haiku 4.5");
		expect(modelLabel("anthropic/claude-3-5-sonnet-20241022")).toBe("Sonnet 3.5");
		expect(modelLabel("openrouter/openai/gpt-4o-mini-2024-07-18")).toBe("GPT-4o Mini");
	});

	test("only one- and two-digit parts join into a version, and a zero minor version drops", () => {
		expect(modelLabel("openai/gpt-4-1106-preview")).toBe("GPT-4 1106 Preview");
		expect(modelLabel("cursor/claude-opus-5-5-1m-fast")).toBe("Opus 5.5 1M Fast");
		expect(modelLabel("anthropic/claude-sonnet-4-0")).toBe("Sonnet 4");
	});

	test("a colon suffix reads in parentheses, whether a router's tier or a thinking level", () => {
		expect(modelLabel("openrouter/openai/o3-mini:batch")).toBe("o3 Mini (batch)");
		expect(modelLabel("anthropic/claude-sonnet-5-5:high")).toBe("Sonnet 5.5 (high)");
	});

	test("a reseller's model belongs to the family's org", () => {
		expect(modelOrg("cursor/claude-opus-4-7")).toBe("anthropic");
		expect(modelOrg("cursor/composer-2")).toBe("cursor");
	});

	test("a router's org/model id names the org", () => {
		expect(modelLabel("openrouter/~anthropic/claude-opus-latest")).toBe("Opus Latest");
		expect(modelOrg("openrouter/~anthropic/claude-opus-latest")).toBe("anthropic");
		expect(modelLabel("openrouter/moonshotai/kimi-k3")).toBe("Kimi K3");
		expect(modelOrg("openrouter/z-ai/glm-5.3")).toBe("z-ai");
	});

	test("provider ids and skill names read as titles, keeping brand casing", () => {
		expect(providerLabel("openai-codex")).toBe("OpenAI Codex");
		expect(providerLabel("openrouter")).toBe("OpenRouter");
		expect(providerLabel("anthropic-api")).toBe("API credits");
		expect(providerOrg("anthropic-api")).toBe("anthropic");
		expect(modelOrg("anthropic-api/claude-opus-5-5")).toBe("anthropic");
		expect(skillLabel("poteto-mode")).toBe("Poteto Mode");
		expect(skillLabel("Poteto Mode")).toBe("Poteto Mode");
	});
});

describe("day labels", () => {
	test("a time in the current year reads as its day, and one a day earlier across new year as its month and year", () => {
		const now = new Date(2026, 0, 2, 9);
		expect(dayLabel(new Date(2026, 0, 1, 23).toISOString(), now)).not.toContain("2026");
		expect(dayLabel(new Date(2025, 11, 31, 23).toISOString(), now)).toContain("2025");
	});

	test("a list time reads as its time on today's date, its day earlier this year, and its full date in an earlier year", () => {
		const now = new Date(2026, 0, 2, 9);
		const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
		expect(listTime(new Date(2026, 0, 2, 8, 5).getTime(), now)).toBe(clock.format(new Date(2026, 0, 2, 8, 5)));
		expect(listTime(new Date(2026, 0, 1, 23).getTime(), now)).toBe(dayLabel(new Date(2026, 0, 1, 23).toISOString(), now));
		const lastYear = listTime(new Date(2025, 11, 31, 23).getTime(), now);
		expect([lastYear.includes("2025"), lastYear.includes("31")]).toEqual([true, true]);
	});
});

describe("ages", () => {
	const now = Date.parse("2026-10-02T12:00:00Z");
	const ago = (minutes: number, compact: boolean): string => age(now - minutes * 60_000, { compact, now });
	const minutes = [0, 0.9, 1, 59, 60, 23 * 60 + 59, 24 * 60, -5];

	test("a compact age shows its largest whole unit, rounding down at each boundary", () => {
		expect(minutes.map(at => ago(at, true))).toEqual(["<1m", "<1m", "1m", "59m", "1h", "23h", "1d", "<1m"]);
	});

	test("a full age shows hours with their minutes", () => {
		expect(minutes.map(at => ago(at, false))).toEqual(["0m", "0m", "1m", "59m", "1h 0m", "23h 59m", "1d", "0m"]);
	});
});

describe("countdown", () => {
	const now = Date.parse("2026-10-05T10:00:00Z");
	const later = (seconds: number) => countdownWords(now + seconds * 1000, now);

	test("reads in its largest unit and the next one's remainder", () => {
		expect(later(3 * 86_400 + 9 * 3600 + 20 * 60)).toBe("in 3 d 9 h");
		expect(later(2 * 3600 + 14 * 60 + 50)).toBe("in 2 h 14 min");
		expect(later(14 * 60 + 30)).toBe("in 14 min 30 s");
		expect(later(30)).toBe("in 30 s");
	});

	test("drops a remainder of 0, and never reads less than a second", () => {
		expect(later(3600)).toBe("in 1 h");
		expect(later(2 * 86_400 + 30 * 60)).toBe("in 2 d");
		expect(later(59)).toBe("in 59 s");
		expect(later(0.2)).toBe("in 1 s");
		expect(later(-5)).toBe("in 1 s");
	});

	test("counts a part second up, so the last half second of an hour still reads an hour", () => {
		expect(later(3599.5)).toBe("in 1 h");
		expect(later(3599)).toBe("in 59 min 59 s");
	});

	test("a duration reads the same way, under a second as such", () => {
		expect(durationWords(300)).toBe("under 1 s");
		expect(durationWords(3000)).toBe("3 s");
		expect(durationWords(65_000)).toBe("1 min 5 s");
	});
});

describe("command labels", () => {
	test("absolute paths read as their last segment, and the rest stays as typed", () => {
		expect(commandLabel("/opt/homebrew/bin/node /Users/me/app/node_modules/.bin/tsc --noEmit -w")).toBe("node tsc --noEmit -w");
		expect(commandLabel("smoke-hold: /bin/zsh -l -c bun -e 'x/y'")).toBe("smoke-hold: zsh -l -c bun -e 'x/y'");
		expect(commandLabel("vite --port 5173")).toBe("vite --port 5173");
	});
});

describe("sameDir", () => {
	const workspace = { cwd: "/Users/me/code/webapp", cwdDisplay: "~/code/webapp" };
	test("a workspace matches as resolved or as displayed", () => {
		expect(sameDir(workspace.cwd, workspace)).toBe(true);
		expect(sameDir(workspace.cwdDisplay, workspace)).toBe(true);
	});
	test("another directory, or no workspace, does not match", () => {
		expect(sameDir("~/code/omp-agents", workspace)).toBe(false);
		expect(sameDir("", workspace)).toBe(false);
		expect(sameDir(workspace.cwd, null)).toBe(false);
	});
});
