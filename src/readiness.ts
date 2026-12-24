/** The starter kit's state, which Get started cannot obtain from its existing stores. */
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { type FileStep, planStarterKit, STARTER_KIT_MARKETPLACE } from "../templates/omp/install";
import { agentDir } from "./omp/config";
import { dirs, marketplaceRegistry, pluginRegistryDiscovery, settingsRegistry } from "./omp/modules";
import { displayPath } from "./paths";
import { ompTemplateDir } from "./server/resources";
import type { EditedKitFile, StarterKitStatus } from "./shared/readiness";

const PSTACK = "pstack@cursor-plugins";

/** The pstack skills the kit's extension linked beside omp's plugin registry, counting only links whose skill still exists. */
export function linkedPstackSkills(registryPath: string): number {
	const dir = join(dirname(registryPath), "pstack-skills");
	if (!existsSync(dir)) return 0;
	return readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isSymbolicLink() && existsSync(join(dir, entry.name, "SKILL.md"))).length;
}

/** The planned files you edited that lack lines of the kit's version; a line you only moved is not missing. */
export function editedKitFiles(files: readonly FileStep[]): EditedKitFile[] {
	return files.flatMap(({ action, current, dest, text }) => {
		if (action !== "keep" || current === undefined) return [];
		const mine = new Set(current.split("\n").map(line => line.trimEnd()));
		const missing = text.split("\n").map(line => line.trimEnd()).filter(line => line !== "" && !mine.has(line));
		return missing.length > 0 ? [{ path: displayPath(dest), missing }] : [];
	});
}

export async function readStarterKitStatus(): Promise<StarterKitStatus> {
	const registryPath = marketplaceRegistry.getInstalledPluginsRegistryPath();
	const [marketplaces, userPlugins, projectPlugins] = await Promise.all([
		marketplaceRegistry.readMarketplacesRegistry(marketplaceRegistry.getMarketplacesRegistryPath()),
		marketplaceRegistry.readInstalledPluginsRegistry(registryPath),
		pluginRegistryDiscovery.resolveOrDefaultProjectRegistryPath(dirs.getProjectDir()).then(path => path ? marketplaceRegistry.readInstalledPluginsRegistry(path) : null),
	]);
	const plugins = new Set(Object.keys(userPlugins.plugins));
	if (projectPlugins) for (const id of Object.keys(projectPlugins.plugins)) plugins.add(id);
	const plan = planStarterKit(ompTemplateDir, agentDir, {
		knownSettings: new Set(settingsRegistry.all().map(setting => setting.id)),
		hasMarketplace: marketplaces.marketplaces.some(marketplace => marketplace.name === STARTER_KIT_MARKETPLACE.name),
		plugins,
	});
	const actions = [...plan.files, ...plan.obsolete, ...plan.settings, plan.marketplace, ...plan.plugins, ...plan.mcpServers].map(step => step.action);
	return {
		pending: actions.filter(action => action === "create" || action === "update" || action === "remove").length,
		kept: actions.filter(action => action === "keep").length,
		total: actions.length,
		edited: editedKitFiles(plan.files),
		pstack: { installed: plugins.has(PSTACK), skills: linkedPstackSkills(registryPath) },
	};
}
