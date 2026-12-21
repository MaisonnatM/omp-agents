/** Settings › SSH access: this computer's SSH server, the keys allowed to sign in to it, and the command that does. */
import { IconPlusSmall, IconTrashCan } from "central-icons";
import { type FormEvent, useEffect, useId, useState } from "react";
import { errorText } from "../../../src/json";
import { SSH_ACCESS_INSTALL_PATH, SSH_ACCESS_KEYS_PATH, SSH_ACCESS_PATH, type SshAccessView, type SshKeyChange } from "../../../src/shared/ssh-access";
import { getJson, putJson } from "../../api";
import { useAction } from "../../use-action";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyableCode } from "../copyable-code";
import { Field } from "../form-field";
import { LIST_SURFACE } from "../integrations/integration-row";
import { ErrorText, FIELD, LoadingRows, Section } from "./editor";

/** The SSH server's state as a word, colored only when it needs the user. */
function ServerBadge({ view }: { view: SshAccessView }) {
	if (view.running) return <Badge size="compact">On</Badge>;
	return (
		<Badge size="compact" color="amber">
			{view.installed ? "Off" : "Not installed"}
		</Badge>
	);
}

/** SSH access: whether the server runs, with the button that turns it on, the command, and the keys. */
export function SshAccessTab({ active }: { active: boolean }) {
	const [view, setView] = useState<SshAccessView | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [key, setKey] = useState("");
	const keyId = useId();

	useEffect(() => {
		if (!active) return;
		const controller = new AbortController();
		getJson<SshAccessView>(SSH_ACCESS_PATH, controller.signal).then(
			next => {
				if (controller.signal.aborted) return;
				setView(next);
				setError(null);
			},
			(err: unknown) => {
				if (!controller.signal.aborted) setError(errorText(err));
			},
		);
		return () => controller.abort();
	}, [active]);

	const install = useAction(async () => {
		setView(await putJson<SshAccessView>(SSH_ACCESS_INSTALL_PATH, {}));
	}, null);
	const change = useAction(async (next: SshKeyChange) => {
		setView(await putJson<SshAccessView>(SSH_ACCESS_KEYS_PATH, next));
		if (next.op === "add") setKey("");
	}, null);
	const add = (event: FormEvent): void => {
		event.preventDefault();
		void change.run({ op: "add", key: key.trim() });
	};
	const prompt = view?.asksPermission ? " Windows asks for permission on this computer first." : "";

	if (!view) return <Section title="SSH access">{error ? <ErrorText>{error}</ErrorText> : <LoadingRows label="Reading SSH access…" rows={2} />}</Section>;
	return (
		<>
			<Section
				title="SSH access"
				meta="Sign in to this computer's terminal from your other computers over SSH. Only computers whose key is listed below can sign in."
				actions={view.supported && <ServerBadge view={view} />}
			>
				{!view.supported ? (
					<p className="text-xs text-muted-foreground">The dashboard can turn on SSH only on Windows and macOS. You can still list the keys allowed to sign in.</p>
				) : (
					!view.running && (
						<div className="flex flex-wrap items-center gap-3">
							<Button type="button" variant="secondary" size="compact" loading={install.pending} onClick={() => void install.run()}>
								{view.installed ? "Turn on SSH" : "Install and turn on SSH"}
							</Button>
							<p className="text-xs text-muted-foreground">The system asks for permission on this computer first.</p>
						</div>
					)
				)}
				{install.error && <ErrorText>{install.error}</ErrorText>}
				{view.running && (
					<div className="space-y-1">
						<p className="text-xs text-muted-foreground">From another computer whose key is listed below, run:</p>
						<CopyableCode value={`ssh ${view.user}@${view.hosts[0] ?? "<this computer's address>"}`} label="Copy command" className="min-h-6 bg-surface-4 px-2 font-mono text-sm" />
						{view.hosts.length === 0 && <p className="text-xs text-muted-foreground">Turn on Tailscale to reach this computer by name from anywhere.</p>}
					</div>
				)}
			</Section>
			<Section title="Allowed keys" meta={view.isAdmin ? `${view.user} is an administrator, so these keys live in Windows' administrators key file.` : undefined}>
				{view.keys === null ? (
					<p className="text-sm text-muted-foreground">Windows lets only a program running as administrator read this list, so it can't be shown here. Keys you add still work.</p>
				) : view.keys.length === 0 ? (
					<p className="text-sm text-muted-foreground">No keys yet. Add one below, or click Allow SSH next to this computer in Settings › Machines on your laptop.</p>
				) : (
					<ul aria-label="Allowed keys" className={LIST_SURFACE}>
						{view.keys.map(entry => (
							<li key={entry.fingerprint} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
								<div className="min-w-0 flex-1 basis-56">
									<p className="truncate text-sm font-medium">{entry.comment || entry.type}</p>
									<p className="truncate font-mono text-xs text-muted-foreground">{entry.fingerprint}</p>
								</div>
								<Button variant="ghost" size="compact" leadingIcon={IconTrashCan} disabled={change.pending} aria-label={`Remove ${entry.comment || entry.fingerprint}`} onClick={() => void change.run({ op: "remove", fingerprint: entry.fingerprint })}>
									Remove
								</Button>
							</li>
						))}
					</ul>
				)}
				<form className="space-y-2" onSubmit={add}>
					<div className="flex flex-wrap items-end gap-3">
						<Field label="Public key" htmlFor={keyId}>
							<input id={keyId} value={key} onChange={event => setKey(event.target.value)} placeholder="ssh-ed25519 AAAA… you@laptop" spellCheck={false} className={`${FIELD} block w-96 max-w-full font-mono`} />
						</Field>
						<Button type="submit" variant="secondary" size="compact" leadingIcon={IconPlusSmall} loading={change.pending} disabled={key.trim() === ""}>
							Add key
						</Button>
					</div>
					<p className="text-xs text-muted-foreground">Paste the one line of a .pub file, such as ~/.ssh/id_ed25519.pub on the other computer.{prompt}</p>
					{change.error && <ErrorText>{change.error}</ErrorText>}
				</form>
			</Section>
		</>
	);
}
