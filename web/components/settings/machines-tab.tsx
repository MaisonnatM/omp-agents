/** Settings › Machines: the other computers this one paired with through their Phone access, whether each answers on this build, and the form that adds one. */
import { IconPencil, IconPlusSmall, IconTrashCan } from "central-icons";
import { type FormEvent, useEffect, useState } from "react";
import { errorText } from "../../../src/json";
import { MACHINE_NAME_MAX, type MachineChange, type MachineState, type MachineView } from "../../../src/shared/machines";
import { getJson, putJson } from "../../api";
import { age } from "../../labels";
import { useAction } from "../../use-action";
import { useInlineConfirm } from "../../use-inline-confirm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IntegrationList } from "../integrations/integration-row";
import { ErrorText, FIELD, Section } from "./editor";

/** How often the open tab asks again, as the server checks each machine every minute. */
const REFRESH_MS = 15_000;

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
					{state.lastSeenAt ? `Offline · last seen ${age(Date.parse(state.lastSeenAt))} ago` : "Offline"}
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

/** One machine: its name, which Rename turns into a field, its address and state, and Remove, which asks for a second click. */
function MachineRow({ machine, busy, change }: { machine: MachineView; busy: boolean; change: (next: MachineChange, done?: () => void) => void }) {
	const [draft, setDraft] = useState<string | null>(null);
	const confirm = useInlineConfirm(`machine-remove:${machine.id}`);
	const removing = confirm.isArmed("remove");
	const rename = (event: FormEvent): void => {
		event.preventDefault();
		if (draft === null) return;
		const name = draft.trim();
		if (name === "" || name === machine.name) {
			setDraft(null);
			return;
		}
		change({ op: "rename", id: machine.id, name }, () => setDraft(null));
	};
	return (
		<li className="flex items-center gap-3 px-4 py-2.5">
			<div className="min-w-0 flex-1">
				{draft === null ? (
					<p className="truncate text-sm font-medium">{machine.name}</p>
				) : (
					<form onSubmit={rename}>
						<input
							autoFocus
							aria-label={`Rename ${machine.name}`}
							value={draft}
							maxLength={MACHINE_NAME_MAX}
							onChange={event => setDraft(event.target.value)}
							onBlur={rename}
							onKeyDown={event => {
								if (event.key === "Escape") {
									event.preventDefault();
									setDraft(null);
								}
							}}
							className={`${FIELD} w-64 max-w-full`}
						/>
					</form>
				)}
				<p className="break-all text-xs text-muted-foreground">{machine.url}</p>
			</div>
			<StateBadge state={machine.state} />
			{draft === null && (
				<Button variant="ghost" size="compact" leadingIcon={IconPencil} disabled={busy} onClick={() => setDraft(machine.name)}>
					Rename
				</Button>
			)}
			<Button variant={removing ? "destructive-outline" : "ghost"} size="compact" leadingIcon={IconTrashCan} disabled={busy} {...confirm.props("remove", () => change({ op: "remove", id: machine.id }))}>
				{removing ? "Remove?" : "Remove"}
			</Button>
		</li>
	);
}

/** The machines, read when the tab opens and every few seconds while it stays open, and the pairing form. */
export function MachinesTab({ active }: { active: boolean }) {
	const [machines, setMachines] = useState<MachineView[] | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [link, setLink] = useState("");
	const [name, setName] = useState("");

	useEffect(() => {
		if (!active) return;
		const controller = new AbortController();
		const load = (): void => {
			// An abort makes `getJson` reject, and neither it nor an answer that arrives with it must show.
			getJson<MachineView[]>("/api/machines", controller.signal).then(
				next => {
					if (controller.signal.aborted) return;
					setMachines(next);
					setError(null);
				},
				(err: unknown) => {
					if (!controller.signal.aborted) setError(errorText(err));
				},
			);
		};
		load();
		const timer = window.setInterval(load, REFRESH_MS);
		return () => {
			window.clearInterval(timer);
			controller.abort();
		};
	}, [active]);

	// Sent one at a time; `done` runs once the server took the change, so a refused rename keeps its field open.
	const change = useAction(async (next: MachineChange, done: () => void) => {
		setMachines(await putJson<MachineView[]>("/api/machines", next));
		done();
	}, null);
	const pending = change.state.kind === "pending" ? change.state.args[0] : null;
	const add = (event: FormEvent): void => {
		event.preventDefault();
		change.run({ op: "add", link: link.trim(), name: name.trim() }, () => {
			setLink("");
			setName("");
		});
	};

	return (
		<>
			<Section
				title="Add a machine"
				meta="On the other computer, turn on Settings › Phone access and click Pair a phone, then paste the link it shows. Both computers must run the same version of the dashboard."
			>
				<form className="flex flex-wrap items-end gap-2" onSubmit={add}>
					<label className="space-y-1 text-sm">
						Pairing link
						<input value={link} onChange={event => setLink(event.target.value)} placeholder="https://studio.tailnet.ts.net/#pair=…" className={`${FIELD} block w-96 max-w-full`} />
					</label>
					<label className="space-y-1 text-sm">
						Name
						<input value={name} maxLength={MACHINE_NAME_MAX} onChange={event => setName(event.target.value)} placeholder="Studio" className={`${FIELD} block w-48 max-w-full`} />
					</label>
					<Button type="submit" variant="secondary" size="compact" leadingIcon={IconPlusSmall} loading={pending?.op === "add"} disabled={pending !== null || link.trim() === ""}>
						Add machine
					</Button>
				</form>
			</Section>
			<Section title="Machines" meta="Removing a machine forgets its key here. To sign this computer out there too, remove it under Paired phones on that machine.">
				{error && <ErrorText>{error}</ErrorText>}
				{change.error && <ErrorText>{change.error}</ErrorText>}
				{machines === null ? null : machines.length === 0 ? (
					<p className="text-sm text-muted-foreground">No machines yet. Add one with its pairing link.</p>
				) : (
					<IntegrationList label="Machines">
						{machines.map(machine => (
							<MachineRow key={machine.id} machine={machine} busy={pending !== null} change={(next, done = () => {}) => change.run(next, done)} />
						))}
					</IntegrationList>
				)}
			</Section>
		</>
	);
}
