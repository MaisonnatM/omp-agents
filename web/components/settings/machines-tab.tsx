/** Settings › Machines: the sessions the paired machines run, the other computers this one paired with through their Phone access, whether each answers on this build, and the form that adds one. */
import { IconPlusSmall, IconTrashCan } from "central-icons";
import { type FormEvent, useContext, useId, useState } from "react";
import { DEVICE_NAME_MAX } from "../../../src/shared/access";
import { installCommand, type MachineFacts, type MachineState, type MachineView } from "../../../src/shared/machines";
import { age } from "../../labels";
import { machinesStore, writeMachines } from "../../reads";
import { useAction } from "../../use-action";
import { useInlineConfirm } from "../../use-inline-confirm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SidebarMenu } from "@/components/ui/sidebar";
import { CopyableCode } from "../copyable-code";
import { SessionListsContext } from "../dashboard-context";
import { RemoteHostRow } from "../session-row";
import { Field } from "../form-field";
import { machineIcon, OS_LABELS } from "../machine-icon";
import { LIST_SURFACE, MetaDot } from "../integrations/integration-row";
import { EditBar, ErrorText, FIELD, LoadingRows, SaveError, Section, useEditor } from "./editor";

/** The state as a word, colored only when it needs the user. */
function StateBadge({ state }: { state: MachineState }) {
	switch (state.kind) {
		case "checking":
			return <Badge size="compact">Checking</Badge>;
		case "online":
			return <Badge size="compact">Online</Badge>;
		case "offline":
			return (
				<Badge size="compact" color="amber">
					Offline
				</Badge>
			);
		case "needs-update":
			return (
				<Badge size="compact" color="amber">
					Needs update
				</Badge>
			);
		default: {
			const never: never = state;
			return never;
		}
	}
}

/** What a machine said of itself: its system and omp version, each tool as a badge with its version, a missing one in amber over the command that installs it. */
function MachineFactsLines({ facts }: { facts: MachineFacts }) {
	const missing = facts.tools.filter(fact => fact.version === null);
	return (
		<div className="space-y-1.5">
			<p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
				<span>
					{OS_LABELS[facts.os]} · omp {facts.ompVersion}
				</span>
				{facts.tools.map(({ tool, version }) =>
					version === null ? (
						<Badge key={tool} size="compact" color="amber">
							{tool} missing
						</Badge>
					) : (
						<Badge key={tool} size="compact">
							{version ? `${tool} ${version}` : tool}
						</Badge>
					),
				)}
			</p>
			{missing.length > 0 && (
				<ul aria-label="Install commands" className="space-y-0.5 text-xs">
					{missing.map(({ tool }) => (
						<li key={tool} className="flex min-w-0 items-center gap-2">
							<span className="w-16 shrink-0 text-muted-foreground">{tool}</span>
							<CopyableCode value={installCommand(facts.os, tool)} label={`Copy the command that installs ${tool}`} className="font-mono" />
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

/** One machine: its system's icon and its name, which Rename turns into a field, its address, when an offline one last answered, its state, what it said of itself, and Remove, which asks for a second click. */
function MachineRow({ machine }: { machine: MachineView }) {
	const editor = useEditor<string, void>(machine.name, name => writeMachines({ op: "rename", id: machine.id, name }));
	const remove = useAction(() => writeMachines({ op: "remove", id: machine.id }), null);
	const confirm = useInlineConfirm(`machine-remove:${machine.id}`);
	const removing = confirm.isArmed("remove");
	const editing = editor.state.phase !== "viewing";
	const { state, facts } = machine;
	const OsIcon = machineIcon(facts?.os ?? null);
	const rename = (event: FormEvent): void => {
		event.preventDefault();
		if (editor.dirty) void editor.submit();
		else editor.cancel();
	};
	return (
		<li className="space-y-2 px-4 py-3">
			<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
				<div className="min-w-0 flex-1 basis-56">
					{editing ? (
						<form onSubmit={rename}>
							<input
								autoFocus
								aria-label={`Name of ${machine.name}`}
								value={editor.draft}
								maxLength={DEVICE_NAME_MAX}
								disabled={editor.state.phase === "saving"}
								onChange={event => editor.change(event.target.value)}
								onKeyDown={event => {
									if (event.key === "Escape") {
										event.preventDefault();
										editor.cancel();
									}
								}}
								className={`${FIELD} w-64 max-w-full`}
							/>
						</form>
					) : (
						<p className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
							<OsIcon className="size-4 shrink-0 text-muted-foreground" />
							<span className="truncate">{machine.name}</span>
						</p>
					)}
					<p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
						<span className="break-all">{machine.url}</span>
						{state.kind === "offline" && (
							<>
								<MetaDot />
								<span>{state.lastSeenAt ? `last seen ${age(Date.parse(state.lastSeenAt))} ago` : "not reached since the dashboard started"}</span>
							</>
						)}
					</p>
				</div>
				<div className="flex shrink-0 items-center gap-1.5">
					<StateBadge state={state} />
					<EditBar editor={editor} label={machine.name} start="Rename" />
					{!editing && (
						<Button
							variant={removing ? "destructive-outline" : "ghost"}
							size="compact"
							leadingIcon={IconTrashCan}
							disabled={remove.pending}
							aria-label={removing ? `Confirm removing ${machine.name}` : `Remove ${machine.name}`}
							{...confirm.props("remove", () => remove.run())}
						>
							{removing ? "Remove?" : "Remove"}
						</Button>
					)}
				</div>
			</div>
			{facts && <MachineFactsLines facts={facts} />}
			<SaveError editor={editor} />
			{remove.error && <ErrorText>{remove.error}</ErrorText>}
		</li>
	);
}

/** The machines, read when the tab opens and again while it stays open, and the pairing form. */
/** Each paired machine's live sessions under its name, which open here through this computer, as the More group's Machines row promises; nothing while none runs. */
function MachineSessions() {
	const groups = useContext(SessionListsContext)?.machines ?? [];
	if (groups.length === 0) return null;
	return (
		<Section title="Sessions" meta="What your paired machines run now. Opening one shows it here, through this computer.">
			{groups.map(({ machine, hosts }) => {
				const Icon = machineIcon(machine.os);
				const lastSeenAt = machine.lastSeenAt === null ? null : Date.parse(machine.lastSeenAt);
				return (
					<div key={machine.id} className="space-y-1">
						<h4 className="flex items-center gap-2 text-[13px] font-medium">
							<Icon aria-hidden className="size-4 text-muted-foreground" />
							<span className="truncate">{machine.name}</span>
							{lastSeenAt !== null && (
								<Badge size="compact" color="amber" aria-label={`Offline, last seen ${age(lastSeenAt)} ago`}>
									Offline {age(lastSeenAt, { compact: true })}
								</Badge>
							)}
						</h4>
						<SidebarMenu aria-label={`omp sessions on ${machine.name}`} className="gap-px">
							{hosts.map(host => (
								<RemoteHostRow key={host.instanceId} host={host} placement="hidden" />
							))}
						</SidebarMenu>
					</div>
				);
			})}
		</Section>
	);
}

export function MachinesTab({ active }: { active: boolean }) {
	const entry = machinesStore.usePolling(null, active);
	const machines = entry.read?.data ?? null;
	const [link, setLink] = useState("");
	const [name, setName] = useState("");
	const linkId = useId();
	const nameId = useId();
	const add = useAction(async (pairingLink: string, machineName: string) => {
		await writeMachines({ op: "add", link: pairingLink, name: machineName });
		setLink("");
		setName("");
	}, null);
	const submit = (event: FormEvent): void => {
		event.preventDefault();
		add.run(link.trim(), name.trim());
	};

	return (
		<>
			<MachineSessions />
			<Section
				title="Add a machine"
				meta="On the other computer, turn on Settings › Phone access and click Pair a phone, then paste the link it shows. Both computers must run the same version of the dashboard."
			>
				<form className="space-y-3" onSubmit={submit}>
					<div className="flex flex-wrap items-end gap-3">
						<Field label="Pairing link" htmlFor={linkId}>
							<input id={linkId} value={link} onChange={event => setLink(event.target.value)} placeholder="https://studio.tailnet.ts.net/#pair=…" className={`${FIELD} block w-96 max-w-full`} />
						</Field>
						<Field label="Name" htmlFor={nameId}>
							<input id={nameId} value={name} maxLength={DEVICE_NAME_MAX} onChange={event => setName(event.target.value)} placeholder="Studio" className={`${FIELD} block w-48 max-w-full`} />
						</Field>
						<Button type="submit" variant="secondary" size="compact" leadingIcon={IconPlusSmall} loading={add.pending} disabled={link.trim() === ""}>
							Add machine
						</Button>
					</div>
					{add.error && <ErrorText>{add.error}</ErrorText>}
				</form>
			</Section>
			<Section title="Machines" meta="Removing a machine forgets its key here. To sign this computer out there too, remove it under Paired phones on that machine.">
				{entry.error && <ErrorText>{entry.error}</ErrorText>}
				{machines === null ? (
					!entry.error && <LoadingRows label="Reading machines…" rows={2} />
				) : machines.length === 0 ? (
					<p className="text-sm text-muted-foreground">No machines yet. Add one with its pairing link.</p>
				) : (
					<ul aria-label="Machines" className={LIST_SURFACE}>
						{machines.map(machine => (
							<MachineRow key={machine.id} machine={machine} />
						))}
					</ul>
				)}
			</Section>
		</>
	);
}
