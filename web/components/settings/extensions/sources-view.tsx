import { useId } from "react";
import { Button } from "@/components/ui/button";
import { readTime } from "../../../labels";
import { isSubmitChord } from "../../form-dialog";
import { Field, FIELD } from "../../form-field";
import { IntegrationList } from "../../integrations/integration-row";
import { Section } from "../editor";
import type { Extensions } from "./use-extensions";

export function SourcesView({ ext }: { ext: Extensions }) {
	const id = useId();
	const { snapshot, busy, setConfirmation, armed, send, source, setSource, registryUrl, setRegistryUrl } = ext;
	return (
		<div className="mx-auto max-w-5xl space-y-8 px-6 py-6">
			<Section title="Marketplaces" meta="Adding or refreshing a source fetches its catalog. Removing a source keeps its installed packages.">
				<IntegrationList label="Marketplaces">
					{snapshot?.sources.map((entry) => (
						<li key={entry.name} className="flex flex-wrap items-center gap-3 p-4">
							<div className="min-w-0 flex-1 space-y-1">
								<h4 className="text-sm font-medium">{entry.name}</h4>
								<p className="break-all font-mono text-xs text-muted-foreground">{entry.sourceUri}</p>
								<p className="text-xs text-muted-foreground">
									{entry.updatedAt ? `Last refreshed ${readTime(Date.parse(entry.updatedAt))}` : "Last refresh not recorded"}
								</p>
							</div>
							<Button
								size="compact"
								variant="outline"
								disabled={busy}
								onClick={() =>
									setConfirmation({
										title: "Refresh marketplace",
										detail: `Fetch the latest catalog from ${entry.sourceUri}. Installed packages are not updated.`,
										change: { kind: "source-refresh", name: entry.name },
									})
								}
							>
								Refresh catalog
							</Button>
							<Button
								size="compact"
								variant="destructive-outline"
								disabled={busy}
								{...armed.props(`source:${entry.name}`, () => void send({ kind: "source-remove", name: entry.name }))}
							>
								{armed.isArmed(`source:${entry.name}`) ? "Confirm remove" : "Remove"}
							</Button>
						</li>
					))}
				</IntegrationList>
				<form
					className="space-y-3"
					onSubmit={(event) => {
						event.preventDefault();
						if (!busy)
							setConfirmation({
								title: "Add marketplace",
								detail: `Fetch a catalog from ${source}. This does not install any package.`,
								change: { kind: "source-add", source },
							});
					}}
					onKeyDown={(event) => {
						if (isSubmitChord(event)) {
							event.preventDefault();
							if (!busy) event.currentTarget.requestSubmit();
						}
					}}
				>
					<Field label="Marketplace source" htmlFor={`${id}-source`} hint="Use a GitHub owner/repository, git URL, or local catalog path accepted by omp.">
						<input
							id={`${id}-source`}
							required
							className={`${FIELD} w-full`}
							value={source}
							onChange={(event) => setSource(event.target.value)}
							placeholder="owner/repository"
						/>
					</Field>
					<Button size="compact" variant="outline" disabled={busy}>
						Add marketplace
					</Button>
				</form>
			</Section>
			<Section title="Skill registry">
				<p className="break-all text-sm text-muted-foreground">Effective: {snapshot?.registry.url ?? "Reading…"}</p>
				{snapshot?.registry.overridden && (
					<p className="text-xs text-muted-foreground">
						This workspace overrides the global registry {snapshot.registry.global}. Saving below changes the global value only.
					</p>
				)}
				<form
					className="space-y-3"
					onSubmit={(event) => {
						event.preventDefault();
						if (!busy)
							setConfirmation({
								title: "Save registry URL",
								detail: `Use ${registryUrl ?? snapshot?.registry.global} for global skill-registry requests. A workspace override still wins.`,
								change: { kind: "registry", url: registryUrl ?? snapshot?.registry.global ?? "" },
							});
					}}
					onKeyDown={(event) => {
						if (isSubmitChord(event)) {
							event.preventDefault();
							if (!busy) event.currentTarget.requestSubmit();
						}
					}}
				>
					<Field label="Global registry URL" htmlFor={`${id}-registry`}>
						<input
							type="url"
							id={`${id}-registry`}
							required
							className={`${FIELD} w-full`}
							value={registryUrl ?? snapshot?.registry.global ?? ""}
							onChange={(event) => setRegistryUrl(event.target.value)}
						/>
					</Field>
					<Button size="compact" variant="outline" disabled={busy}>
						Save registry URL
					</Button>
				</form>
			</Section>
		</div>
	);
}
