import { IconBlocks } from "central-icons";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ERROR_TEXT, isSubmitChord } from "../../form-dialog";
import { CH_CLOSE, CH_NEXT, CH_PREVIOUS, DetailBar, ListSplit } from "../../list-split";
import { SearchField } from "../../search-field";
import { Choice } from "./choice";
import { KIND } from "./shared";
import type { Extensions } from "./use-extensions";

export function DiscoverView({ ext }: { ext: Extensions }) {
	const id = useId();
	const {
		catalog,
		catalogRequest,
		catalogSource,
		pickCatalog,
		catalogSelected,
		setCatalogSelected,
		catalogOpen,
		catalogIndex,
		refreshCatalog,
		query,
		setQuery,
		busy,
		setInstall,
	} = ext;
	return (
		<>
			<form
				className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-4 pb-3"
				onSubmit={(event) => {
					event.preventDefault();
					if (!catalog.refreshing) refreshCatalog();
				}}
				onKeyDown={(event) => {
					if (isSubmitChord(event)) {
						event.preventDefault();
						if (!catalog.refreshing) event.currentTarget.requestSubmit();
					}
				}}
			>
				<Choice
					inline
					id={`${id}-catalog`}
					label="Catalog"
					value={catalogSource}
					options={[
						{ value: "marketplaces", label: "Marketplace plugins" },
						{ value: "registry", label: "Registry skills" },
					]}
					onChange={pickCatalog}
				/>
				<SearchField label="Search catalog" placeholder="Search packages…" query={query} onQuery={setQuery} />
				<Button size="compact" variant="outline" disabled={catalog.refreshing}>
					{catalogSource === "registry" ? "Search registry" : "Read cached catalogs"}
				</Button>
			</form>
			{catalog.error && (
				<p role="alert" className={`${ERROR_TEXT} px-4 py-2`}>
					{catalog.error}
				</p>
			)}
			<ListSplit
				widthKey="omp-agents.extensions-discover-split"
				resizeLabel="Resize the catalog list"
				detailLabel="Open catalog package"
				empty={{ icon: IconBlocks, title: "Select a catalog package", hint: "Review the package before installing it." }}
				list={
					<div className="p-2">
						{!catalogRequest && (
							<p className="p-4 text-sm text-muted-foreground">
								Search the skill registry explicitly, or read your marketplaces' cached catalogs. Refresh a marketplace in Sources to fetch its latest
								catalog.
							</p>
						)}
						{catalog.data?.diagnostics.map((message, i) => (
							<p key={i} className={`${ERROR_TEXT} p-3`}>
								{message}
							</p>
						))}
						{catalog.data && catalog.data.entries.length === 0 && (
							<p className="p-4 text-sm text-muted-foreground">No packages found. Try a different search or add a marketplace in Sources.</p>
						)}
						<ul aria-label="Catalog results">
							{catalog.data?.entries.map((entry) => (
								<li key={entry.key}>
									<button
										type="button"
										aria-current={catalogSelected === entry.key ? "true" : undefined}
										onClick={() => setCatalogSelected(entry.key)}
										className={cn(
											"w-full space-y-1 rounded-md p-3 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring",
											catalogSelected === entry.key && "bg-accent",
										)}
									>
										<span className="block text-sm font-medium">{entry.name}</span>
										<span className="block text-xs text-muted-foreground">
											{entry.source} · {entry.version ?? "Version not declared"}
										</span>
										<span className="line-clamp-2 block text-xs text-muted-foreground">{entry.description}</span>
									</button>
								</li>
							))}
						</ul>
						{catalog.data && (
							<div className="flex items-center justify-between gap-3 p-3">
								<Button
									size="compact"
									variant="outline"
									disabled={catalog.data.page <= 1 || catalog.refreshing}
									onClick={() => refreshCatalog(catalog.data!.page - 1)}
								>
									Previous page
								</Button>
								<span className="text-xs text-muted-foreground">Page {catalog.data.page}</span>
								<Button
									size="compact"
									variant="outline"
									disabled={!catalog.data.more || catalog.refreshing}
									onClick={() => refreshCatalog(catalog.data!.page + 1)}
								>
									Next page
								</Button>
							</div>
						)}
					</div>
				}
				detail={
					catalogOpen ? (
						<div key={catalogOpen.key}>
							<DetailBar
								leading={KIND[catalogOpen.kind]}
								previous={{
									icon: CH_PREVIOUS,
									label: "Previous catalog package",
									onClick: catalogIndex > 0 ? () => setCatalogSelected(catalog.data!.entries[catalogIndex - 1]!.key) : undefined,
								}}
								next={{
									icon: CH_NEXT,
									label: "Next catalog package",
									onClick:
										catalog.data && catalogIndex + 1 < catalog.data.entries.length
											? () => setCatalogSelected(catalog.data!.entries[catalogIndex + 1]!.key)
											: undefined,
								}}
								close={{ icon: CH_CLOSE, label: "Close catalog package", onClick: () => setCatalogSelected(null) }}
							/>
							<div className="space-y-5 p-6">
								<h2 className="break-words text-lg font-semibold">{catalogOpen.name}</h2>
								<p className="text-sm text-muted-foreground">{catalogOpen.description}</p>
								<p className="text-xs text-muted-foreground">
									{catalogOpen.source} · {catalogOpen.version ?? "Version not declared"}
								</p>
								<p className="text-sm text-muted-foreground">Contribution details available after installation.</p>
								<Button size="compact" disabled={busy} onClick={() => setInstall({ entry: catalogOpen })}>
									Review install
								</Button>
							</div>
						</div>
					) : null
				}
			/>
		</>
	);
}
