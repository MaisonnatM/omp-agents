import { describe, expect, test } from "bun:test";
import type { CatalogModel } from "../shared/models";
import { type AgentModels, findAgentModelUpdates, findModelUpdates, upgradeEdits } from "./model-updates";

const listed = (selector: string): CatalogModel => ({ selector, provider: selector.slice(0, selector.indexOf("/")), name: selector.slice(selector.indexOf("/") + 1), contextWindow: null, thinking: [] });
const catalog = [
	"anthropic/claude-opus-5-5",
	"anthropic/claude-opus-5-6",
	"anthropic/claude-haiku-4-5",
	"anthropic/claude-sonnet-4-5-20250929",
	"anthropic/claude-sonnet-4-6",
	"openai-codex/gpt-6.1-sol",
	"openai-codex/gpt-6.2-sol",
	"openai-codex/gpt-6-astra",
	"openai-codex/gpt-6-luna",
	"openai-codex/gpt-6.1-luna",
	"openai-codex/gpt-6-2025-08-07",
	"openai-codex/gpt-6.1",
	"cursor/cursor-grok-4.6-fast",
	"cursor/grok-4.7",
	"cursor/grok-4.7-fast",
	"cursor/grok-4.8",
	"cursor/gemini-3.1-pro",
	"cursor/gemini-3.5-flash",
	"cursor/gemini-3.8-flash",
	"cursor/gemini-4-argon",
	"cursor/composer-2.5",
	"cursor/composer-2.6",
].map(listed);
const connected = new Set(["anthropic", "openai-codex", "cursor"]);

describe("findModelUpdates", () => {
	test("a role or fallback on an older version gets the newest of its own line, so GPT tiers stay apart", () => {
		const routing = {
			modelRoles: { default: "anthropic/claude-opus-5-5:high", slow: "anthropic/claude-opus-5-5", smol: "anthropic/claude-haiku-4-5" },
			fallbackChains: { default: ["openai-codex/gpt-6.1-sol:high", "openai-codex/gpt-6-astra:xhigh"], smol: ["openai-codex/gpt-6-luna", "anthropic/claude-opus-5-5"] },
		};
		expect(findModelUpdates(catalog, routing, connected)).toEqual([
			{ provider: "anthropic", from: { id: "claude-opus-5-5", name: "claude-opus-5-5" }, to: { id: "claude-opus-5-6", name: "claude-opus-5-6" }, uses: ["default", "slow", "smol fallbacks"] },
			{ provider: "openai-codex", from: { id: "gpt-6.1-sol", name: "gpt-6.1-sol" }, to: { id: "gpt-6.2-sol", name: "gpt-6.2-sol" }, uses: ["default fallbacks"] },
			{ provider: "openai-codex", from: { id: "gpt-6-luna", name: "gpt-6-luna" }, to: { id: "gpt-6.1-luna", name: "gpt-6.1-luna" }, uses: ["smol fallbacks"] },
		]);
	});

	test("Gemini and Grok move within their own tier and speed, and an older Grok id with Cursor's prefix is the same line", () => {
		const moved = (selector: string) => findModelUpdates(catalog, { modelRoles: { default: selector }, fallbackChains: {} }, connected).map(({ to }) => to.id);
		expect(moved("cursor/gemini-3.5-flash:high")).toEqual(["gemini-3.8-flash"]);
		expect(moved("cursor/gemini-3.1-pro:high")).toEqual([]);
		expect(moved("cursor/grok-4.7")).toEqual(["grok-4.8"]);
		expect(moved("cursor/grok-4.7-fast")).toEqual([]);
		expect(moved("cursor/cursor-grok-4.6-fast")).toEqual(["grok-4.7-fast"]);
	});

	test("a dated snapshot, another vendor's model, a provider not connected, and the newest version get none", () => {
		const routing = {
			modelRoles: { pinned: "anthropic/claude-sonnet-4-5-20250929", composer: "cursor/composer-2.5", newest: "anthropic/claude-opus-5-6" },
			fallbackChains: { default: ["openai-codex/gpt-6-luna"] },
		};
		expect(findModelUpdates(catalog, routing, new Set(["anthropic", "cursor"]))).toEqual([]);
		expect(findModelUpdates(catalog, { modelRoles: {}, fallbackChains: { default: ["openai-codex/gpt-6-2025-08-07"] } }, connected)).toEqual([]);
	});
});

describe("findAgentModelUpdates", () => {
	const agent = (name: string, definition: string[], more: Partial<AgentModels> = {}): AgentModels => ({ name, definition, disabled: false, ...more });
	const found = (agents: AgentModels[], allowed: string[] = []) => findAgentModelUpdates(catalog, agents, allowed, connected).map(({ from, to, uses }) => [from.id, to.id, uses]);

	test("agents on an older version share one update per model, whatever their level or place in the list", () => {
		expect(found([agent("codex", ["openai-codex/gpt-6.1-sol:xhigh"]), agent("council", ["anthropic/claude-opus-5-5:high", "openai-codex/gpt-6.1-sol:high"])])).toEqual([
			["gpt-6.1-sol", "gpt-6.2-sol", ["codex", "council"]],
			["claude-opus-5-5", "claude-opus-5-6", ["council"]],
		]);
	});

	test("an override replaces the definition, and a role, a disabled agent, an inherited model, and the newest version get none", () => {
		const old = "anthropic/claude-opus-5-5";
		const newest = "anthropic/claude-opus-5-6:high";
		expect(found([agent("moved", [old], { user: newest }), agent("role", ["@plan"]), agent("off", [old], { disabled: true }), agent("inherits", []), agent("newest", [newest])])).toEqual([]);
		expect(found([agent("held", [newest], { user: [old] })])).toEqual([["claude-opus-5-5", "claude-opus-5-6", ["held"]]]);
	});

	test("an older allowed model counts only while its newest version is not allowed too", () => {
		expect(found([], ["anthropic/claude-opus-5-5", "anthropic/claude-opus-5-6", "openai-codex/gpt-6.1-sol"])).toEqual([["gpt-6.1-sol", "gpt-6.2-sol", ["task.perCallModelAllow"]]]);
	});
});

describe("upgradeEdits", () => {
	test("every role and chain entry on the old model moves to the new one, keeping its level and the other entries", () => {
		const routing = {
			modelRoles: { default: "anthropic/claude-opus-5-5:high", slow: "anthropic/claude-opus-5-5:auto", plan: "anthropic/claude-haiku-4-5" },
			fallbackChains: { smol: ["anthropic/claude-haiku-4-5", "anthropic/claude-opus-5-5:low"], "openai-codex/gpt-6.1-sol": ["anthropic/claude-opus-5-5"] },
		};
		expect(upgradeEdits(routing, catalog, "anthropic", "claude-opus-5-5", "claude-opus-5-6")).toEqual([
			{ kind: "role", role: "default", primary: "anthropic/claude-opus-5-6:high" },
			{ kind: "role", role: "slow", primary: "anthropic/claude-opus-5-6:auto" },
			{ kind: "role", role: "smol", fallbacks: ["anthropic/claude-haiku-4-5", "anthropic/claude-opus-5-6:low"] },
			{ kind: "model-chain", key: "openai-codex/gpt-6.1-sol", fallbacks: ["anthropic/claude-opus-5-6"] },
		]);
	});
});
