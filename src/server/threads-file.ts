/** The threads' links to the replies they started on, saved in `threads.json` as `{ threads }`. */
import { ReducerFile } from "../fs";
import { isObject, parseAll } from "../json";
import { addThread, type ThreadLink } from "../shared/threads";

const text = (value: unknown): value is string => typeof value === "string" && value !== "";

const parseLink = (value: unknown): ThreadLink | null =>
	isObject(value) && text(value.sessionId) && text(value.parentSessionId) && text(value.anchorEntryId)
		? { sessionId: value.sessionId, parentSessionId: value.parentSessionId, anchorEntryId: value.anchorEntryId }
		: null;

export class ThreadsFile extends ReducerFile<readonly ThreadLink[], [ThreadLink]> {
	constructor(path: string) {
		super(path, {
			parse: value => (isObject(value) ? parseAll(value.threads, parseLink) : null),
			toJson: threads => ({ threads }),
			holds: "a list of threads",
			empty: [],
			reduce: addThread,
		});
	}
}
