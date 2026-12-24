/** Setup facts owned by omp and the starter kit installer, without checklist copy or saved completion. */
export type CollabAutoStart = "off" | "view" | "control";
/** The terminal publishing a person can choose on Get started; turning it off stays in omp's own settings. */
export type TerminalAccess = Exclude<CollabAutoStart, "off">;
export const isTerminalAccess = (value: unknown): value is TerminalAccess => value === "view" || value === "control";

/** pstack, the plugin behind `/ship`'s plan and poteto mode: whether omp's registry lists it, and how many of its skills the kit links for sessions to load. */
export interface PstackStatus {
	installed: boolean;
	/** Links in `~/.omp/plugins/pstack-skills` whose skill is still on disk. */
	skills: number;
}

/** A starter kit file you edited, which updates leave alone, and the kit's lines it lacks. */
export interface EditedKitFile {
	/** Where it is, with the home directory as `~`. */
	path: string;
	/** In the kit's order, blank lines left out. */
	missing: string[];
}

/** A non-forced installer plan. Customized files and settings count as present. */
export interface StarterKitStatus {
	pending: number;
	kept: number;
	total: number;
	/** The files you edited that lack lines of the kit's version. */
	edited: EditedKitFile[];
	pstack: PstackStatus;
}
