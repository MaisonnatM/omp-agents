/** The statuses programs outside the dashboard's terminals report through `POST /api/program-status`, by program record id, kept in memory. */
import { DAY_MS } from "../shared/days";
import type { ProgramRecord, ProgramUpdate } from "../shared/program-status";

/** A record no report renewed for this long goes. */
export const PROGRAM_STATUS_KEPT_MS = DAY_MS;

export class ProgramStatuses {
	readonly #records = new Map<string, ProgramRecord>();
	readonly #onChange: () => void;
	readonly #now: () => number;
	/** Drops the records that expired, set for the oldest one's expiry while any record is kept. */
	#expiry: NodeJS.Timeout | undefined;

	/** `onChange` runs after every change, an expiry included; `now` is the clock. */
	constructor(onChange: () => void, now: () => number = Date.now) {
		this.#onChange = onChange;
		this.#now = now;
	}

	/** Every record, the one reported last first. */
	get list(): ProgramRecord[] {
		return [...this.#records.values()].toSorted((a, b) => b.at - a.at);
	}

	/** Keeps `update`'s status under its id, or removes the record on a reset. */
	apply(update: ProgramUpdate): void {
		const dropped = this.#drop();
		const removed = update.status === null && this.#records.delete(update.id);
		if (update.status !== null) this.#records.set(update.id, { id: update.id, ...update.status, app: update.app, at: this.#now() });
		this.#schedule();
		if (dropped || removed || update.status !== null) this.#onChange();
	}

	/** Removes the records no report renewed for {@link PROGRAM_STATUS_KEPT_MS}. */
	expire(): void {
		const dropped = this.#drop();
		this.#schedule();
		if (dropped) this.#onChange();
	}

	/** Whether any record expired, now removed. */
	#drop(): boolean {
		const now = this.#now();
		let dropped = false;
		for (const [id, record] of this.#records) {
			if (now - record.at < PROGRAM_STATUS_KEPT_MS) continue;
			this.#records.delete(id);
			dropped = true;
		}
		return dropped;
	}

	#schedule(): void {
		clearTimeout(this.#expiry);
		this.#expiry = undefined;
		if (this.#records.size === 0) return;
		const oldest = Math.min(...Array.from(this.#records.values(), record => record.at));
		// Unref'd, so a record waiting to expire never keeps the server from exiting.
		this.#expiry = setTimeout(() => this.expire(), oldest + PROGRAM_STATUS_KEPT_MS - this.#now()).unref();
	}
}
