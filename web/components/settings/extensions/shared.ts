import type { ExtensionChange, ExtensionContribution, ExtensionKind, ExtensionPackage } from "../../../../src/shared/extensions";

export const packageKey = (pkg: ExtensionPackage): string => JSON.stringify(pkg.target);
export const contributionKey = (item: ExtensionContribution): string => JSON.stringify([item.kind, item.provider, item.scope, item.path]);
export const inventoryNote = (pkg: ExtensionPackage): string | null =>
	pkg.inventory === "unavailable"
		? "omp does not expose a static inventory for disabled or overridden package roots."
		: pkg.inventory === "undiscovered"
			? "No contributions discovered. Check the inventory warnings before treating this as empty."
			: null;
export type View = "installed" | "discover" | "preview" | "sources";
export type Confirmation = { title: string; detail: string; change: Exclude<ExtensionChange, { kind: "uninstall" | "source-remove" }> };
export const KIND: Record<ExtensionKind, string> = { marketplace: "Marketplace plugin", plugin: "npm / linked plugin", "registry-skill": "Registry skill" };
