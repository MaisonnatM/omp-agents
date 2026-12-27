import { IconArrowRight, IconArrowRotateCounterClockwise, IconExclamationTriangle } from "central-icons";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	AUTO_SYNC_MINUTES,
	DEFAULT_SYNC_REPO,
	DEFAULT_SYNC_SETTINGS,
	missingGithubRepo,
	NEVER_SYNCED,
	SYNC_ITEMS,
	type SyncAnswer,
	type SyncConflict,
	type SyncOutcome,
	type SyncSettings,
	type SyncSide,
	type SyncSkip,
} from "../../../src/shared/settings-sync";
import type { StarterKitStatus } from "../../../src/shared/readiness";
import { putJson } from "../../api";
import { useEditableRead } from "../../editable-read";
import { starterKitStore } from "../../reads";
import { hashForPage } from "../../routing";
import { useAction } from "../../use-action";
import { age } from "../../labels";
import { showKitStep } from "../get-started";
import { Callout, IntegrationList } from "../integrations/integration-row";
import { ErrorText, FIELD, Section } from "./editor";
import { ToggleSwitch } from "../toggle-switch";

const SKIP_REASON: Record<SyncSkip["reason"], string> = { link: "a link", binary: "not text", large: "over 1 MB", credential: "looks like it holds a credential" };
const SIDE_LABEL: Record<SyncSide, string> = { local: "This machine", remote: "Remote" };
const ITEM_LABEL = Object.fromEntries(SYNC_ITEMS.map(item => [item.id, item.label]));
const ago = (at: number): string => (Date.now() - at < 60_000 ? "just now" : `${age(at)} ago`);

type Pending = "save" | "sync" | "create";
/** A write the tab sends: the control that sent it, the request, and what clears once it lands. */
type SyncWrite = { of: Pending; request: () => Promise<SyncAnswer>; done: () => void };

/** A count of `paths` that opens their list, with those in `deleted` marked. */
function Paths({ verb, paths, deleted = [] }: { verb: string; paths: string[]; deleted?: string[] }) {
	if (paths.length === 0) return null;
	const gone = paths.filter(path => deleted.includes(path)).length;
	return (
		<details className="text-xs">
			<summary className="cursor-pointer text-muted-foreground">
				{verb} {paths.length} {paths.length === 1 ? "file" : "files"}
				{gone > 0 && `, ${gone} deleted`}
			</summary>
			<ul className="mt-1 max-h-60 space-y-0.5 overflow-auto text-muted-foreground">
				{paths.map(path => (
					<li key={path}>
						<span className="font-mono">{path}</span>
						{deleted.includes(path) && ", deleted"}
					</li>
				))}
			</ul>
		</details>
	);
}

function Skipped({ skipped }: { skipped: SyncSkip[] }) {
	if (skipped.length === 0) return null;
	return (
		<div className="space-y-1 text-xs text-muted-foreground">
			<p>Left on this machine:</p>
			<ul className="space-y-0.5">
				{skipped.map(skip => (
					<li key={skip.path}>
						<span className="font-mono">{skip.path}</span>, {SKIP_REASON[skip.reason]}
					</li>
				))}
			</ul>
		</div>
	);
}

function ConflictRow({ conflict, choice, onChoose }: { conflict: SyncConflict; choice: SyncSide | undefined; onChoose: (side: SyncSide) => void }) {
	return (
		<li className="space-y-2 px-4 py-3">
			<div className="flex flex-wrap items-center gap-3">
				<div className="min-w-0 flex-1">
					<p className="truncate font-mono text-sm">{conflict.path}</p>
					<p className="text-xs text-muted-foreground">{ITEM_LABEL[conflict.item]}</p>
				</div>
				<div role="group" aria-label={`Keep ${conflict.path} from`} className="flex gap-1">
					{(["local", "remote"] as const).map(side => (
						<Button key={side} variant="ghost" size="compact" active={choice === side} aria-pressed={choice === side} onClick={() => onChoose(side)}>
							{SIDE_LABEL[side]}
						</Button>
					))}
				</div>
			</div>
			<details className="text-xs">
				<summary className="cursor-pointer text-muted-foreground">Compare</summary>
				<div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
					{(["local", "remote"] as const).map(side => (
						<section key={side} className="min-w-0 space-y-1">
							<h4 className="font-medium">{SIDE_LABEL[side]}</h4>
							<pre aria-label={`${conflict.path} on ${SIDE_LABEL[side].toLowerCase()}`} className="max-h-80 min-w-0 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2">
								{conflict[side] ?? "Deleted"}
							</pre>
						</section>
					))}
				</div>
			</details>
		</li>
	);
}

/** What this computer lacks of the starter kit, which Sync never carries, or null when it has all of it. */
function kitGap({ pending, total, pstack }: StarterKitStatus): string | null {
	if (pending > 0) return `This computer is missing ${pending} of the starter kit's ${total} parts.`;
	if (!pstack.installed || pstack.skills === 0) return "This computer does not load pstack, which the starter kit installs.";
	return null;
}

/** Warns when the starter kit is missing here: Sync carries your files and extensions, never the plugins poteto mode runs on. */
function KitWarning({ active }: { active: boolean }) {
	const kit = starterKitStore.usePolling(null, active).read?.data;
	const gap = kit && kitGap(kit);
	if (!gap) return null;
	return (
		<Callout
			tone="warning"
			icon={IconExclamationTriangle}
			role="status"
			action={
				<Button variant="secondary" size="compact" trailingIcon={IconArrowRight} render={<a href={hashForPage({ kind: "get-started" })} />} onClick={showKitStep}>
					Install the starter kit
				</Button>
			}
		>
			{gap} Sync carries your extensions but never plugins, such as pstack, so poteto mode stays broken until you install the kit here.
		</Callout>
	);
}

function LastSync({ last }: { last: SyncOutcome | null }) {
	if (!last) return <p className="text-xs text-muted-foreground">Not synced yet.</p>;
	switch (last.kind) {
		case "failed":
			return (
				<ErrorText>
					Sync failed {ago(last.at)}: {last.error}
				</ErrorText>
			);
		case "conflict":
			return null;
		case "held":
			return (
				<div className="space-y-1">
					<p role="alert" className="text-xs">
						Paused {ago(last.at)}: this sync would delete {last.deletes.length} files from the remote, and so from your other machines. Press Sync to go ahead.
					</p>
					<Paths verb="Would delete" paths={last.deletes} />
				</div>
			);
		case "synced":
			return (
				<div className="space-y-1">
					<p role="status" className="text-xs text-muted-foreground">
						Synced {ago(last.at)}.{last.received.length + last.sent.length === 0 && " Nothing changed."}
					</p>
					<Paths verb="Received" paths={last.received} deleted={last.deleted} />
					<Paths verb="Sent" paths={last.sent} deleted={last.deleted} />
					<Skipped skipped={last.skipped} />
				</div>
			);
		default: {
			const unhandled: never = last;
			return unhandled;
		}
	}
}

/** The Git remote that carries the portable settings between machines, a sync, its last outcome and conflicts, and what syncs. */
export function SyncTab({ active }: { active: boolean }) {
	const read = useEditableRead<SyncAnswer>(active ? "/api/sync" : null);
	const [draft, setDraft] = useState<Pick<SyncSettings, "remote" | "branch"> | null>(null);
	const [repoName, setRepoName] = useState(DEFAULT_SYNC_REPO);
	const write = useAction(async ({ request, done }: SyncWrite) => {
		await read.write(request);
		done();
	}, null);
	const pending = write.state.kind === "pending" ? write.state.args[0].of : null;
	const [choices, setChoices] = useState<Record<string, SyncSide>>({});
	const answer = read.data;
	const settings = answer?.settings ?? DEFAULT_SYNC_SETTINGS;
	const shown = draft ?? settings;
	const last = answer?.last ?? null;
	const conflicted = last?.kind === "conflict" ? last : null;
	const missing = last?.kind === "failed" ? missingGithubRepo(settings.remote, last.error) : null;

	const save = (next: SyncSettings, done = (): void => {}): void => write.run({ of: "save", request: () => putJson("/api/sync", next), done });
	const sync = (chosen: Record<string, SyncSide>): void => write.run({ of: "sync", request: () => putJson("/api/sync/run", { choices: chosen }), done: () => setChoices({}) });
	const create = (name: string): void => write.run({ of: "create", request: () => putJson("/api/sync/create-repo", { name }), done: () => setDraft(null) });
	const submit = (event: FormEvent): void => {
		event.preventDefault();
		save({ ...settings, ...shown }, () => setDraft(null));
	};
	const submitCreate = (event: FormEvent): void => {
		event.preventDefault();
		create(repoName.trim());
	};
	const changed = draft !== null && (draft.remote.trim() !== settings.remote || draft.branch.trim() !== settings.branch);
	const decided = conflicted?.conflicts.every(conflict => choices[conflict.path]) ?? false;
	const errorOf = (of: Pending) => write.state.kind === "failed" && write.state.args[0].of === of && <ErrorText>{write.state.error}</ErrorText>;
	return (
		<>
			<KitWarning active={active} />
			<Section title="Remote" meta="A Git repository only you can read, such as a private GitHub repository. Sync uses this machine's git credentials and never asks for a password.">
				<form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
					<label className="space-y-1 text-sm">
						Remote
						<input value={shown.remote} onChange={event => setDraft({ ...shown, remote: event.target.value })} placeholder="git@github.com:you/omp-settings.git" className={`${FIELD} block w-96 max-w-full`} />
					</label>
					<label className="space-y-1 text-sm">
						Branch
						<input value={shown.branch} onChange={event => setDraft({ ...shown, branch: event.target.value })} className={`${FIELD} block w-32`} />
					</label>
					<Button type="submit" variant="secondary" size="compact" loading={pending === "save"} disabled={!answer || pending !== null || !changed}>
						Save
					</Button>
				</form>
				{errorOf("save")}
				{answer && settings.remote === "" && (
					<>
						<form className="flex flex-wrap items-end gap-2" onSubmit={submitCreate}>
							<label className="space-y-1 text-sm">
								New repository
								<input value={repoName} onChange={event => setRepoName(event.target.value)} autoCapitalize="none" spellCheck={false} className={`${FIELD} block w-56`} />
							</label>
							<Button type="submit" variant="secondary" size="compact" loading={pending === "create"} disabled={pending !== null || repoName.trim() === ""}>
								Create private repository on GitHub
							</Button>
							<p className="basis-full text-xs text-muted-foreground">No repository yet? gh creates a private one under your GitHub account, or under an organization you name as owner/name.</p>
						</form>
						{errorOf("create")}
					</>
				)}
			</Section>
			<Section
				title="Last sync"
				meta={`Fetches the remote, merges each file with this machine's against the last sync, sends what changed here, and writes what changed there. After your first sync, it runs on its own every ${AUTO_SYNC_MINUTES} minutes.`}
				actions={
					<Button variant="secondary" size="compact" leadingIcon={IconArrowRotateCounterClockwise} loading={pending === "sync"} disabled={!answer || pending !== null || settings.remote === ""} onClick={() => sync({})}>
						Sync
					</Button>
				}
			>
				{read.error && <p className="text-xs text-destructive-foreground">{read.error}</p>}
				{errorOf("sync")}
				{answer && settings.remote === "" && <p className="text-xs text-muted-foreground">Name or create a remote above to sync.</p>}
				{answer && <LastSync last={last} />}
				{missing && (
					<div className="space-y-2">
						<Button variant="secondary" size="compact" loading={pending === "create"} disabled={pending !== null} onClick={() => create(missing)}>
							Create {missing} on GitHub
						</Button>
						{errorOf("create")}
					</div>
				)}
				{conflicted && (
					<div className="space-y-3">
						<p role="alert" className="text-xs">
							{conflicted.conflicts.length === 1 ? "1 file" : `${conflicted.conflicts.length} files`} changed both here and on the remote. The sync {ago(conflicted.at)} changed nothing on either side; choose which version each keeps, then sync again.
						</p>
						<IntegrationList label="Conflicts">
							{conflicted.conflicts.map(conflict => (
								<ConflictRow key={conflict.path} conflict={conflict} choice={choices[conflict.path]} onChoose={side => setChoices(now => ({ ...now, [conflict.path]: side }))} />
							))}
						</IntegrationList>
						<Skipped skipped={conflicted.skipped} />
						<Button variant="primary" size="compact" leadingIcon={IconArrowRotateCounterClockwise} loading={pending === "sync"} disabled={pending !== null || !decided} onClick={() => sync(choices)}>
							Sync with these choices
						</Button>
					</div>
				)}
			</Section>
			<Section title="What syncs" meta="Turning an item off leaves it as it is, here and on the remote.">
				<IntegrationList label="Synced items">
					{SYNC_ITEMS.map(item => {
						const on = !settings.excluded.includes(item.id);
						return (
							<li key={item.id}>
								<label className="flex cursor-pointer items-center gap-3 px-4 py-2.5">
									<div className="min-w-0 flex-1">
										<p className="truncate text-sm font-medium">{item.label}</p>
										<p className="truncate text-xs text-muted-foreground">{item.detail}</p>
									</div>
									<ToggleSwitch
										aria-label={`Sync ${item.label}`}
										checked={on}
										disabled={!answer || pending !== null}
										onCheckedChange={next => save({ ...settings, excluded: next ? settings.excluded.filter(id => id !== item.id) : [...settings.excluded, item.id] })}
									/>
								</label>
							</li>
						);
					})}
				</IntegrationList>
			</Section>
			<Section title="Never synced" meta="These stay on the machine that has them, whatever the remote holds.">
				<ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
					{NEVER_SYNCED.map(rule => (
						<li key={rule.what}>{rule.what}</li>
					))}
					<li>Links, binary files, files over 1 MB, and files or lists with text shaped like a token or a private key</li>
					<li>Plugins, such as pstack, which the starter kit installs on each computer</li>
					<li>Routines, scheduled sends, and notices kept on this computer, which belong to this machine and its sessions</li>
				</ul>
			</Section>
		</>
	);
}
