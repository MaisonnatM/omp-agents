/** Where a new session's draft starts: this computer, or a paired machine, and what the draft may do there. */
import { type MachineView, machineRefusal } from "../src/shared/machines";
import type { Workspace } from "../src/shared/workspaces";

/** One machine in the draft's machine menu: why it cannot be picked now, `null` while it can. */
export interface MachineChoice {
	id: string;
	name: string;
	reason: string | null;
}

/** The draft's machine menu after **This computer**: every paired machine, those not online with why. */
export const machineChoices = (machines: MachineView[]): MachineChoice[] => machines.map(({ id, name, state }) => ({ id, name, reason: machineRefusal(name, state) }));

/**
 * The place a draft starts in. `machine` is `null` for this computer; on a machine, `cwd` is one of its own paths, never
 * mapped to this computer's, and `null` until it has one. What reads or writes this computer's disk, the branch,
 * folder creation, the pinned skill, scheduling, and dictation, holds on this computer only.
 */
export interface DraftPlace {
	machine: { id: string; name: string } | null;
	cwd: string | null;
	workspaces: Workspace[];
	creates: boolean;
	branches: boolean;
	skill: boolean;
	schedulable: boolean;
	dictates: boolean;
	/** Why the draft cannot start where it is, `null` once it can. */
	note: string | null;
}

/** This computer's place in `cwd`, among `workspaces`; or `there`, machine `machine` in `cwd`, its first workspace until one is picked. */
export function draftPlace(here: { cwd: string; workspaces: Workspace[] }, there: { machine: MachineView; cwd: string | null } | null): DraftPlace {
	if (there === null) return { machine: null, ...here, creates: true, branches: true, skill: true, schedulable: true, dictates: true, note: null };
	const { id, name, state, workspaces } = there.machine;
	const cwd = there.cwd ?? workspaces[0]?.cwdDisplay ?? null;
	const note = machineRefusal(name, state) ?? (cwd === null ? `Pick a directory on ${name}.` : null);
	return { machine: { id, name }, cwd, workspaces, creates: false, branches: false, skill: false, schedulable: false, dictates: false, note };
}
