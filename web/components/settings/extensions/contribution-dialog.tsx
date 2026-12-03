import { Button } from "@/components/ui/button";
import type { ExtensionContribution } from "../../../../src/shared/extensions";
import { ERROR_TEXT, FormDialog, FormDialogHeader } from "../../form-dialog";
import { FileView } from "../files-tab";
import { contributionKey } from "./shared";
import type { Extensions } from "./use-extensions";
import { LoadingRows } from "../editor";

export function ContributionDialog({ ext, preview }: { ext: Extensions; preview: ExtensionContribution }) {
	const { snapshot, busy, setConfirmation, setPreview, previewRead } = ext;
	return (
		<FormDialog busy={false} onClose={() => setPreview(null)} className="top-[5vh] w-[min(60rem,calc(100vw-2rem))]">
			<FormDialogHeader title={preview.name} busy={false} />
			<div className="space-y-4 p-4">
				<p className="break-all font-mono text-xs text-muted-foreground">{preview.path}</p>
				<p className="text-xs text-muted-foreground">
					Read-only contribution · {preview.kind} · {preview.scope} · {preview.state}
				</p>
				{snapshot?.packages.some(
					(pkg) => pkg.target.kind === "registry-skill" && pkg.contributions.some((item) => contributionKey(item) === contributionKey(preview)),
				) &&
					preview.kind === "skills" && (
						<div className="space-y-2">
							<p className="text-xs text-muted-foreground">
								This global switch matches the skill name, not its package. It affects all copies named {preview.name}, including authored skills. Workspace
								disabledExtensions can still override it.
							</p>
							<ul className="text-xs text-muted-foreground">
								{snapshot.items
									.filter((item) => item.kind === "skills" && item.name === preview.name)
									.map((item) => (
										<li key={contributionKey(item)} className="break-all">
											{item.path}
										</li>
									))}
							</ul>
							<Button
								size="compact"
								variant="outline"
								disabled={busy}
								onClick={() => {
									setConfirmation({
										title: preview.state === "disabled" ? "Enable named skill" : "Disable named skill",
										detail: `Change disabledExtensions for skill:${preview.name} globally. All matching copies above are affected; workspace overrides are preserved.`,
										change: { kind: "skill-enabled", name: preview.name, enabled: preview.state === "disabled" },
									});
									setPreview(null);
								}}
							>
								{preview.state === "disabled" ? "Enable named skill" : "Disable named skill"}
							</Button>
						</div>
					)}
				{previewRead.error ? (
					<p role="alert" className={ERROR_TEXT}>
						{previewRead.error}
					</p>
				) : previewRead.data ? (
					<FileView readOnly file={previewRead.data} />
				) : (
					<LoadingRows label="Reading contribution…" />
				)}
			</div>
		</FormDialog>
	);
}
