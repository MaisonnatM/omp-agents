import { IntegrationList } from "../../integrations/integration-row";
import { ToggleSwitch } from "../../toggle-switch";
import { Section } from "../editor";
import { Contributions } from "./contributions";
import type { Extensions } from "./use-extensions";

export function PreviewView({ ext }: { ext: Extensions }) {
	const { discoveredItems, setPreview, snapshot, busy, setConfirmation } = ext;
	return (
		<div className="mx-auto max-w-5xl space-y-8 px-6 py-6">
			<Section
				title="Workspace preview"
				meta="Available means omp's discovery selected the item for this workspace. It does not mean a running session loaded it. Paths, kinds, scopes, and shadowed copies stay separate."
			>
				<Contributions items={discoveredItems} onOpen={setPreview} />
				{discoveredItems.length === 0 && <p className="text-sm text-muted-foreground">No contributions match this search.</p>}
			</Section>
			<Section
				title="Discovery providers"
				meta="Provider switches save globally. A workspace configuration can override them. Foreign user sources are opt-in separately from the provider's project sources."
			>
				<IntegrationList label="Discovery providers">
					{snapshot?.providers.map((provider) => (
						<li key={provider.id} className="space-y-3 p-4">
							<div className="space-y-1">
								<h4 className="text-sm font-medium">{provider.name}</h4>
								<p className="text-xs text-muted-foreground">{provider.description}</p>
							</div>
							<div className="flex flex-wrap gap-x-6 gap-y-3 text-xs">
								<label className="flex items-center gap-2">
									<ToggleSwitch
										aria-label={`Enable provider ${provider.name}`}
										checked={provider.enabled}
										disabled={busy}
										onCheckedChange={(enabled) =>
											setConfirmation({
												title: enabled ? "Enable provider" : "Disable provider",
												detail: `${provider.name}: change the global discovery-provider switch. Existing sessions are not reloaded.`,
												change: { kind: "provider", id: provider.id, enabled, userOnly: false },
											})
										}
									/>
									Enable provider
								</label>
								{provider.foreign && (
									<label className="flex items-center gap-2">
										<ToggleSwitch
											aria-label={`Read user sources from ${provider.name}`}
											checked={provider.userEnabled}
											disabled={busy}
											onCheckedChange={(enabled) =>
												setConfirmation({
													title: enabled ? "Read user sources" : "Stop reading user sources",
													detail: `${provider.name}: change the separate global opt-in for this provider's user-level sources.`,
													change: { kind: "provider", id: provider.id, enabled, userOnly: true },
												})
											}
										/>
										Read user sources
									</label>
								)}
							</div>
						</li>
					))}
				</IntegrationList>
			</Section>
		</div>
	);
}
