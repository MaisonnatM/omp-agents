import { IconPackage } from "central-icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ListSplit } from "../../list-split";
import { PackageDetail } from "./package-detail";
import { inventoryNote, KIND, packageKey } from "./shared";
import type { Extensions } from "./use-extensions";
import { LoadingRows } from "../editor";

export function InstalledView({ ext }: { ext: Extensions }) {
	const { read, packages, filtered, clearFilters, setView, selected, setSelected, open, index, busy, setConfirmation, send, setPreview } = ext;
	return (
		<ListSplit
			widthKey="omp-agents.extensions-split"
			resizeLabel="Resize the extension list"
			detailLabel="Open extension"
			empty={{ icon: IconPackage, title: "Select a package", hint: "Read its contributions or manage its installation." }}
			list={
				<div className="p-2">
					{read.data === null && !read.error ? (
						<div className="p-4"><LoadingRows label="Reading installed packages…" /></div>
					) : packages.length === 0 ? (
						<div className="space-y-2 p-4 text-sm">
							<p>{filtered ? "No packages match these filters." : "No packages installed."}</p>
							{filtered ? (
								<Button size="compact" variant="outline" onClick={clearFilters}>
									Clear filters
								</Button>
							) : (
								<>
									<p className="text-muted-foreground">Use Discover to browse a marketplace or registry, or install by package name.</p>
									<Button size="compact" variant="outline" onClick={() => setView("discover")}>
										Browse packages
									</Button>
								</>
							)}
						</div>
					) : (
						<ul aria-label="Installed packages">
							{packages.map((pkg) => (
								<li key={packageKey(pkg)}>
									<button
										type="button"
										aria-current={packageKey(pkg) === selected ? "true" : undefined}
										onClick={() => setSelected(packageKey(pkg))}
										className={cn(
											"w-full space-y-1 rounded-md p-3 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring",
											selected === packageKey(pkg) && "bg-accent",
										)}
									>
										<span className="flex flex-wrap items-baseline justify-between gap-2">
											<span className="break-words text-sm font-medium">{pkg.name}</span>
											<span className="text-xs text-muted-foreground">{pkg.target.scope}</span>
										</span>
										<span className="block text-xs text-muted-foreground">
											{KIND[pkg.target.kind]} · {pkg.version ?? "unversioned"}
										</span>
										<span className="block text-xs text-muted-foreground">
											{pkg.enabled === false
												? "Disabled"
												: pkg.shadowedBy
													? "Overridden by project"
													: !pkg.stored
														? "Files missing"
														: inventoryNote(pkg)
															? "Inventory incomplete"
															: `${pkg.contributions.length} discovered / declared contributions`}
										</span>
									</button>
								</li>
							))}
						</ul>
					)}
				</div>
			}
			detail={
				open ? (
					<PackageDetail
						key={packageKey(open)}
						pkg={open}
						busy={busy}
						onChange={setConfirmation}
						onUninstall={() => void send({ kind: "uninstall", target: open.target })}
						onOpen={setPreview}
						onClose={() => setSelected(null)}
						previous={index > 0 ? () => setSelected(packageKey(packages[index - 1]!)) : undefined}
						next={index + 1 < packages.length ? () => setSelected(packageKey(packages[index + 1]!)) : undefined}
					/>
				) : null
			}
		/>
	);
}
