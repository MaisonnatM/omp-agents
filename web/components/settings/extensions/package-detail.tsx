import { Button } from "@/components/ui/button";
import type { ExtensionContribution, ExtensionPackage } from "../../../../src/shared/extensions";
import { hashForSettings } from "../../../routing";
import { useInlineConfirm } from "../../../use-inline-confirm";
import { CH_CLOSE, CH_NEXT, CH_PREVIOUS, DetailBar } from "../../list-split";
import { Contributions } from "./contributions";
import { type Confirmation, inventoryNote, KIND, packageKey } from "./shared";

export function PackageDetail({
	pkg,
	busy,
	onChange,
	onUninstall,
	onOpen,
	onClose,
	previous,
	next,
}: {
	pkg: ExtensionPackage;
	busy: boolean;
	onChange: (confirmation: Confirmation) => void;
	onUninstall: () => void;
	onOpen: (item: ExtensionContribution) => void;
	onClose: () => void;
	previous?: () => void;
	next?: () => void;
}) {
	const confirm = useInlineConfirm(packageKey(pkg));
	const switchable = pkg.target.kind === "registry-skill" ? null : pkg.target;
	return (
		<div>
			<DetailBar
				leading={`${KIND[pkg.target.kind]} · ${pkg.target.scope}`}
				previous={{ icon: CH_PREVIOUS, label: "Previous package", onClick: previous }}
				next={{ icon: CH_NEXT, label: "Next package", onClick: next }}
				close={{ icon: CH_CLOSE, label: "Close package", onClick: onClose }}
			/>
			<div className="space-y-6 p-6">
				<div className="space-y-2">
					<h2 className="break-words text-lg font-semibold">{pkg.name}</h2>
					{pkg.description && <p className="text-sm text-muted-foreground">{pkg.description}</p>}
					<p className="text-xs text-muted-foreground">
						{pkg.version ?? "Version not reported"}
						{pkg.range ? ` · Requested ${pkg.range}` : ""} · {pkg.source ?? (pkg.target.kind === "registry-skill" ? "Skill registry" : "npm, git, or linked package")}
					</p>
					<p className="break-all font-mono text-xs text-muted-foreground">{pkg.root ?? "Not stored locally"}</p>
					{!pkg.stored && <p className="text-sm text-amber-600 dark:text-amber-400">Files are missing. Update can restore the package from its source.</p>}
					{pkg.shadowedBy && (
						<p className="text-sm text-muted-foreground">Overridden by the project copy. Changing this user copy does not change the project copy.</p>
					)}
				</div>
				{pkg.availableVersion && (
					<p className="text-sm text-muted-foreground">
						Cached catalog update: {pkg.version} → {pkg.availableVersion}. Refresh the source to check for newer versions.
					</p>
				)}
				{pkg.target.kind === "plugin" && (
					<a href={hashForSettings("files")} className="text-xs text-foreground underline-offset-2 hover:underline">
						Inspect project plugin-overrides.json in Files
					</a>
				)}
				<div className="flex flex-wrap gap-2">
					{switchable && pkg.enabled !== null && (
						<Button
							size="compact"
							variant="outline"
							disabled={busy}
							onClick={() =>
								onChange({
									title: pkg.enabled ? "Disable package" : "Enable package",
									detail: `${pkg.name} · ${pkg.target.scope}. ${pkg.target.kind === "marketplace" ? "A project copy can override the user copy; disabling it can reveal the user copy." : "This changes the global plugin switch. A project's plugin-overrides.json may still override it."}`,
									change: { kind: "enabled", target: switchable, enabled: !pkg.enabled },
								})
							}
						>
							{pkg.enabled ? "Disable" : "Enable"}
						</Button>
					)}
					<>
						{pkg.updateNote ? (
							<p className="w-full text-xs text-muted-foreground">{pkg.updateNote}</p>
						) : (
							<Button
								size="compact"
								variant="outline"
								disabled={busy}
								onClick={() =>
									onChange({
										title: "Update package",
										detail: `${pkg.name} · ${pkg.target.scope} · ${pkg.version ?? "unknown version"}. ${pkg.target.kind === "registry-skill" ? `omp resolves the saved range ${pkg.range ?? "latest"} and restores missing files; it does not force a new major version.` : pkg.target.kind === "marketplace" ? "omp reinstalls the version in the cached marketplace catalog. Refresh the source first to fetch a newer catalog." : "omp updates from the original source. Linked packages have no registry update candidate."} Package installation may execute code.`,
										change: { kind: "update", target: pkg.target },
									})
								}
							>
								Update from source
							</Button>
						)}
					</>
					<Button
						size="compact"
						variant="destructive-outline"
						disabled={busy}
						aria-describedby={confirm.isArmed("uninstall") ? "extension-uninstall-scope" : undefined}
						{...confirm.props("uninstall", onUninstall)}
					>
						{confirm.isArmed("uninstall") ? "Confirm uninstall" : "Uninstall"}
					</Button>
					{confirm.isArmed("uninstall") && (
						<p id="extension-uninstall-scope" className="w-full text-xs text-muted-foreground">
							Remove {pkg.name} from {pkg.target.scope === "user" ? "all workspaces" : "this workspace"}. Other scope copies remain installed.
						</p>
					)}
				</div>
				<section className="space-y-3">
					<h3 className="text-sm font-medium">Contributions</h3>
					<p className="text-xs text-muted-foreground">
						Workspace preview, not a running session's inventory. Declared module files have not been executed for this preview.
					</p>
					{inventoryNote(pkg) && <p className="text-sm text-muted-foreground">{inventoryNote(pkg)}</p>}
					<Contributions items={pkg.contributions} onOpen={onOpen} />
				</section>
			</div>
		</div>
	);
}
