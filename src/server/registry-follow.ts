/** The omp registry's listing, which the live sessions follow and the roster shows with why it last failed. */
import { errorText } from "../json";
import { type HostSnapshot, listHosts } from "../omp/collab";
import type { Broadcasts } from "./broadcasts";
import type { EndInbox } from "./end-inbox";
import type { LiveSessions } from "./live-sessions";
import type { SessionFiles } from "./session-files";

interface RegistryFollowEnv {
	sessions: Pick<LiveSessions, "follow" | "restoreListedUnread" | "refreshEvalRuns">;
	pathOf: SessionFiles["pathOf"];
	endInbox: Pick<EndInbox, "drain">;
	broadcasts: Pick<Broadcasts, "pushRoster" | "pushPast">;
}

/** Lists the registry and follows it; its changes reach every socket. */
export class RegistryFollow {
	readonly #env: RegistryFollowEnv;
	#error: string | null = null;
	/**
	 * `unlisted` until the dashboard's start lists it, so a page that connects earlier neither lists nor follows the
	 * registry before reattachAll and the restore of the unread turns finish, nor before the session files are indexed,
	 * which the first listing reads; then `stale` once a poll tick found no listener, and `fresh` once listed again.
	 */
	#state: "unlisted" | "fresh" | "stale" = "unlisted";

	constructor(env: RegistryFollowEnv) {
		this.#env = env;
	}

	/** Why the last listing failed, shown with the roster. */
	get error(): string | null {
		return this.#error;
	}

	/** A poll tick found no page listening, so the next page to connect lists the registry at once. */
	missed(): void {
		this.#state = "stale";
	}

	/** A page connected: lists the registry now if a tick skipped it while nobody listened, rather than at the next tick. */
	opened(): void {
		if (this.#state === "stale") void this.list();
	}

	async list(): Promise<void> {
		const { sessions, pathOf, endInbox, broadcasts } = this.#env;
		let hosts: HostSnapshot[];
		try {
			hosts = await listHosts();
			this.#error = null;
		} catch (err) {
			hosts = [];
			this.#error = errorText(err);
		}
		this.#state = "fresh";
		const joinedOrLeft = sessions.follow(hosts);
		// Only a listing that worked knows which terminal sessions still run.
		if (this.#error === null) sessions.restoreListedUnread(hosts, pathOf);
		// Every listing reads the eval runs again, so their rows follow the harness that records them.
		await sessions.refreshEvalRuns(pathOf);
		// A terminal session that asked to end before the registry listed it.
		void endInbox.drain();
		// Every listing can change a host's row or the registry error; only a session that joins or leaves changes the past list.
		broadcasts.pushRoster();
		if (joinedOrLeft) broadcasts.pushPast();
	}
}
