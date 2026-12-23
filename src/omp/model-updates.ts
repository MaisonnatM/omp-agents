/** Newer versions of the Claude, GPT, Gemini, and Grok models omp's routing and its agents name, and the routing edits that move the routing to them. */
import { type CatalogModel, type RoutingEdit, selectorOf } from "../shared/models";
import type { ModelUpdate } from "../shared/notices";
import { type OmpConfig, type ReadSelector, resolveSelector } from "./config";
import { modelIdentity } from "./modules";
import type { AgentDefinitionPreview } from "../shared/agents";

/** A dated snapshot, such as `claude-sonnet-4-5-20250929` or `gpt-5-2025-08-07`, pins its version on purpose. */
const SNAPSHOT = /-(?:\d{8}|\d{4}-\d{2}-\d{2})$/;

/** The model classes, as omp names them, whose ids carry a version that orders them: Claude, GPT, Gemini, and Grok. */
const VERSIONED_CLASSES: ReadonlySet<string> = new Set(["anthropic", "openai", "gemini", "xai"]);

type Routing = Pick<OmpConfig, "modelRoles" | "fallbackChains">;

/** A selector of the routing that names a listed model: a role's, or entry `index` of a fallback chain. */
interface Routed extends ReadSelector {
	slot: { role: string } | { chain: string; index: number };
}

/**
 * The product line of a model of {@link VERSIONED_CLASSES} and its revision. omp's family alone joins tiers (`gpt` holds
 * `gpt-6-sol` and `gpt-6-luna`), so the line also keeps the id with its first version number masked, and without the
 * `cursor-` that Cursor put before its older Grok ids: `cursor-grok-4.6` came before `grok-4.7`.
 */
function versionOf(provider: string, id: string): { line: string; revision: string } | undefined {
	if (SNAPSHOT.test(id)) return undefined;
	const identity = modelIdentity.classifyModel(provider, id, { lenient: true });
	if (!VERSIONED_CLASSES.has(identity.class) || identity.revision === undefined) return undefined;
	return { line: `${provider}/${identity.family}/${id.replace(/^cursor-/, "").replace(/\d+(?:[.-]\d+)*/, "#")}`, revision: identity.revision };
}

const idOf = (model: CatalogModel): string => model.selector.slice(model.provider.length + 1);

/** Unlike `routedSelectors` in `./config`, leaves out a chain's key: an upgrade rewrites the selectors a chain switches to, not the model it is for. */
function routedModels(routing: Routing, catalog: CatalogModel[]): Routed[] {
	const known = new Set(catalog.map(model => model.selector));
	const read = (slot: Routed["slot"], selector: string): Routed[] => {
		const resolved = resolveSelector(selector, known);
		return resolved ? [{ slot, ...resolved }] : [];
	};
	return [
		...Object.entries(routing.modelRoles).flatMap(([role, selector]) => read({ role }, selector)),
		...Object.entries(routing.fallbackChains).flatMap(([chain, selectors]) => selectors.flatMap((selector, index) => read({ chain, index }, selector))),
	];
}

const useOf = (slot: Routed["slot"]): string => ("role" in slot ? slot.role : `${slot.chain} fallbacks`);

/** A listed model and what names it. */
interface Named extends Pick<ReadSelector, "provider" | "id"> {
	use: string;
}

/** Each model of a connected provider the routing names that has a newer version in `catalog`, with where it is named. */
export const findModelUpdates = (catalog: CatalogModel[], routing: Routing, connected: ReadonlySet<string>): ModelUpdate[] =>
	updatesOf(catalog, routedModels(routing, catalog).map(({ slot, provider, id }) => ({ use: useOf(slot), provider, id })), connected);

/** What {@link findAgentModelUpdates} reads of an agent. */
export type AgentModels = Pick<AgentDefinitionPreview, "name" | "disabled" | "definition" | "user">;

/** The setting that lists the models a `task` call may pick, which also names them in an update's `uses`. */
export const ALLOWED_MODELS_USE = "task.perCallModelAllow";

/**
 * As {@link findModelUpdates}, for the models each enabled agent names itself, by its user override or else its definition,
 * and those `allowed` lets a `task` call pick. A `@role` counts with the routing, and an allowed model whose newest
 * version is allowed too is kept on purpose.
 */
export function findAgentModelUpdates(
	catalog: CatalogModel[],
	agents: AgentModels[],
	allowed: string[],
	connected: ReadonlySet<string>,
): ModelUpdate[] {
	const known = new Set(catalog.map(model => model.selector));
	const read = (use: string, selectors: string[]): Named[] =>
		selectors.flatMap(selector => {
			const resolved = resolveSelector(selector, known);
			return resolved ? [{ use, provider: resolved.provider, id: resolved.id }] : [];
		});
	const allowedModels = read(ALLOWED_MODELS_USE, allowed);
	const allowedSelectors = new Set(allowedModels.map(selectorOf));
	const staleAllowed = allowedModels.filter(model => updatesOf(catalog, [model], connected).some(({ provider, to }) => !allowedSelectors.has(selectorOf({ provider, id: to.id }))));
	const named = agents.filter(agent => !agent.disabled).flatMap(agent => read(agent.name, [agent.user ?? agent.definition].flat()));
	return updatesOf(catalog, [...named, ...staleAllowed], connected);
}

function updatesOf(catalog: CatalogModel[], named: Named[], connected: ReadonlySet<string>): ModelUpdate[] {
	const newest = new Map<string, { model: CatalogModel; revision: string }>();
	for (const model of catalog) {
		const version = versionOf(model.provider, idOf(model));
		const best = version && newest.get(version.line);
		if (version && (!best || Bun.semver.order(version.revision, best.revision) > 0)) newest.set(version.line, { model, revision: version.revision });
	}
	const names = new Map(catalog.map(model => [model.selector, model.name]));
	const updates = new Map<string, ModelUpdate>();
	for (const { use, provider, id } of named) {
		const version = connected.has(provider) ? versionOf(provider, id) : undefined;
		const best = version && newest.get(version.line);
		if (!version || !best || Bun.semver.order(best.revision, version.revision) <= 0) continue;
		const to = idOf(best.model);
		const key = `${selectorOf({ provider, id })}>${to}`;
		const update = updates.get(key) ?? { provider, from: { id, name: names.get(selectorOf({ provider, id })) ?? id }, to: { id: to, name: best.model.name }, uses: [] };
		if (!update.uses.includes(use)) update.uses.push(use);
		updates.set(key, update);
	}
	return [...updates.values()];
}

/** The edits that name `to` wherever the routing names `provider/from`, each keeping its `:level`. */
export function upgradeEdits(routing: Routing, catalog: CatalogModel[], provider: string, from: string, to: string): RoutingEdit[] {
	const moved = routedModels(routing, catalog).filter(routed => routed.provider === provider && routed.id === from);
	const movedTo = ({ suffix }: Routed): string => `${selectorOf({ provider, id: to })}${suffix}`;
	const edits: RoutingEdit[] = moved.flatMap(routed => ("role" in routed.slot ? [{ kind: "role", role: routed.slot.role, primary: movedTo(routed) }] : []));
	const chains = new Map<string, string[]>();
	for (const routed of moved) {
		if (!("chain" in routed.slot)) continue;
		const { chain, index } = routed.slot;
		const fallbacks = chains.get(chain) ?? [...routing.fallbackChains[chain]];
		fallbacks[index] = movedTo(routed);
		chains.set(chain, fallbacks);
	}
	for (const [chain, fallbacks] of chains) {
		edits.push(chain.includes("/") ? { kind: "model-chain", key: chain, fallbacks } : { kind: "role", role: chain, fallbacks });
	}
	return edits;
}
