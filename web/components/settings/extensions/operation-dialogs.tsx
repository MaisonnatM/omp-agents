import { Button } from "@/components/ui/button";
import { ERROR_TEXT, FormDialog, FormDialogHeader } from "../../form-dialog";
import type { Confirmation } from "./shared";
import type { Extensions } from "./use-extensions";

export function ConfirmationDialog({ ext, confirmation }: { ext: Extensions; confirmation: Confirmation }) {
	const { sending, busy, error, setConfirmation, send } = ext;
	return (
		<FormDialog busy={sending} onClose={() => setConfirmation(null)} className="top-[15vh] w-[min(32rem,calc(100vw-2rem))]">
			<FormDialogHeader title={confirmation.title} busy={sending} />
			<div className="space-y-5 p-4">
				<p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{confirmation.detail}</p>
				{error && (
					<p role="alert" className={ERROR_TEXT}>
						{error}
					</p>
				)}
				<div className="flex justify-end gap-2">
					<Button size="compact" variant="outline" disabled={sending} onClick={() => setConfirmation(null)}>
						Cancel
					</Button>
					<Button size="compact" disabled={busy} onClick={() => void send(confirmation.change)}>
						{sending ? "Applying…" : confirmation.title}
					</Button>
				</div>
			</div>
		</FormDialog>
	);
}

export function ScriptApprovalDialog({ ext }: { ext: Extensions }) {
	const { job, sending, error, approve } = ext;
	if (job?.value.state !== "needs-approval") return null;
	return (
		<FormDialog busy={sending} onClose={() => void approve(false)} className="top-[10vh] w-[min(40rem,calc(100vw-2rem))]">
			<FormDialogHeader title="Allow skill scripts" busy={sending} />
			<div className="space-y-4 p-4">
				<p className="text-sm">
					{job.value.approval.id}@{job.value.approval.version} contains scripts.
				</p>
				<p className="text-sm text-muted-foreground">
					Approve only if you trust this exact package and version. Script execution has your account's permissions. Declining is passed to omp's installer.
					This request expires after ten minutes.
				</p>
				<ul className="max-h-64 space-y-1 overflow-y-auto font-mono text-xs">
					{job.value.approval.files.map((file) => (
						<li key={file.path} className="break-all">
							{file.path}
							{file.executable ? " · executable" : ""}
						</li>
					))}
				</ul>
				{error && (
					<p role="alert" className={ERROR_TEXT}>
						{error}
					</p>
				)}
				<div className="flex justify-end gap-2">
					<Button size="compact" variant="outline" disabled={sending} onClick={() => void approve(false)}>
						Decline scripts
					</Button>
					<Button size="compact" disabled={sending} onClick={() => void approve(true)}>
						Allow these scripts
					</Button>
				</div>
			</div>
		</FormDialog>
	);
}
